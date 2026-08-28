import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AuthenticationError,
  createAuthenticatorFromEnvironment,
  LocalJwksJwtAuthenticator,
  TrustedHeaderAuthenticator,
  authenticationStatus,
} from '../server/authentication';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = keys.publicKey.export({ format: 'jwk' });
const jwks = { keys: [{ ...publicJwk, kid: 'key-2026', alg: 'RS256', use: 'sig' }] };
const now = 1_786_444_800;

function token(
  claims: Record<string, unknown> = {},
  header: Record<string, unknown> = {},
  privateKey = keys.privateKey,
) {
  const encodedHeader = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'key-2026', ...header })).toString('base64url');
  const encodedClaims = Buffer.from(JSON.stringify({
    iss: 'https://identity.internal.example',
    aud: 'cbw-risk-platform',
    sub: 'analyst-jwt',
    name: '分析人员甲',
    roles: ['analyst'],
    iat: now - 60,
    exp: now + 300,
    ...claims,
  })).toString('base64url');
  const signature = sign('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedClaims}`), privateKey).toString('base64url');
  return `${encodedHeader}.${encodedClaims}.${signature}`;
}

function authenticator() {
  return new LocalJwksJwtAuthenticator({
    issuer: 'https://identity.internal.example',
    audience: 'cbw-risk-platform',
    jwks,
    clock: () => now,
    clockToleranceSeconds: 30,
  });
}

describe('离线本地 JWKS JWT 认证', () => {
  it('验证 RS256 签名、签发方、受众、有效期、主体和角色', async () => {
    await expect(authenticator().authenticate({ authorization: `Bearer ${token()}` })).resolves.toEqual({
      id: 'analyst-jwt',
      displayName: '分析人员甲',
      roles: ['analyst'],
    });
  });

  it('接受受众数组并去重合法角色', async () => {
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({
      aud: ['another-service', 'cbw-risk-platform'],
      roles: ['analyst', 'analyst', 'auditor'],
    })}` })).resolves.toMatchObject({ roles: ['analyst', 'auditor'] });
  });

  it('缺少令牌、格式无效和超长令牌返回稳定中文认证错误', async () => {
    await expect(authenticator().authenticate({})).rejects.toMatchObject({
      code: 'AUTHENTICATION_REQUIRED', message: '需要提供 Bearer 访问令牌。',
    });
    await expect(authenticator().authenticate({ authorization: 'Basic abc' })).rejects.toMatchObject({
      code: 'AUTHENTICATION_INVALID',
    });
    await expect(authenticator().authenticate({ authorization: `Bearer ${'x'.repeat(16_385)}` })).rejects.toMatchObject({
      code: 'AUTHENTICATION_INVALID', message: '访问令牌长度超过安全限制。',
    });
  });

  it('拒绝签名篡改、未知密钥和非 RS256 算法', async () => {
    const valid = token();
    const [header, , signature] = valid.split('.');
    const tamperedPayload = Buffer.from(JSON.stringify({
      iss: 'https://identity.internal.example', aud: 'cbw-risk-platform', sub: 'attacker', roles: ['system_administrator'], exp: now + 300,
    })).toString('base64url');
    await expect(authenticator().authenticate({ authorization: `Bearer ${header}.${tamperedPayload}.${signature}` }))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_INVALID', message: '访问令牌签名无效。' });
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({}, { kid: 'unknown' })}` }))
      .rejects.toMatchObject({ message: '访问令牌引用了未知签名密钥。' });
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({}, { alg: 'HS256' })}` }))
      .rejects.toMatchObject({ message: '访问令牌算法必须是 RS256。' });
  });

  it('拒绝过期、未生效、错误签发方/受众和未来签发时间', async () => {
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({ exp: now - 31 })}` }))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_EXPIRED', message: '访问令牌已过期。' });
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({ nbf: now + 31 })}` }))
      .rejects.toMatchObject({ message: '访问令牌尚未生效。' });
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({ iat: now + 31 })}` }))
      .rejects.toMatchObject({ message: '访问令牌签发时间晚于当前时间。' });
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({ iss: 'wrong' })}` }))
      .rejects.toMatchObject({ message: '访问令牌签发方无效。' });
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({ aud: 'wrong' })}` }))
      .rejects.toMatchObject({ message: '访问令牌受众无效。' });
  });

  it('拒绝空主体、未知角色和控制字符姓名', async () => {
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({ sub: '' })}` }))
      .rejects.toMatchObject({ message: '访问令牌 sub 不能为空。' });
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({ roles: ['root'] })}` }))
      .rejects.toMatchObject({ message: '访问令牌 roles 必须包含至少一个受支持角色。' });
    await expect(authenticator().authenticate({ authorization: `Bearer ${token({ name: 'line\nbreak' })}` }))
      .rejects.toMatchObject({ message: '访问令牌 name 包含不安全字符或超过长度限制。' });
  });

  it('拒绝无效 JWKS 配置并把认证配置问题映射为 500', () => {
    expect(() => new LocalJwksJwtAuthenticator({ issuer: 'issuer', audience: 'audience', jwks: { keys: [] } }))
      .toThrow('本地 JWKS 必须包含至少一个密钥。');
    expect(() => new LocalJwksJwtAuthenticator({
      issuer: 'issuer', audience: 'audience', jwks: { keys: [{ ...publicJwk, kid: 'key', alg: 'HS256' }] },
    })).toThrow('必须是用于签名的 RS256 RSA 公钥。');
    expect(authenticationStatus(new AuthenticationError('AUTHENTICATION_CONFIGURATION_INVALID', '配置错误'))).toBe(500);
    expect(authenticationStatus(new AuthenticationError('AUTHENTICATION_REQUIRED', '缺少身份'))).toBe(401);
  });
});

describe('显式开发身份头认证', () => {
  const development = new TrustedHeaderAuthenticator();

  it('只在已选择该模式时读取身份和中文百分号编码名称', async () => {
    await expect(development.authenticate({
      'x-principal-id': 'designer-dev',
      'x-principal-roles': 'model_designer,auditor',
      'x-principal-name': encodeURIComponent('模型设计者乙'),
    })).resolves.toEqual({
      id: 'designer-dev', roles: ['model_designer', 'auditor'], displayName: '模型设计者乙',
    });
  });

  it('拒绝缺少身份、未知角色和名称控制字符', async () => {
    await expect(development.authenticate({ 'x-principal-roles': 'analyst' })).rejects.toMatchObject({
      code: 'AUTHENTICATION_REQUIRED',
    });
    await expect(development.authenticate({ 'x-principal-id': 'dev', 'x-principal-roles': 'root' }))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_INVALID' });
    await expect(development.authenticate({
      'x-principal-id': 'dev', 'x-principal-roles': 'analyst', 'x-principal-name': 'bad%0Aname',
    })).rejects.toMatchObject({ code: 'AUTHENTICATION_INVALID' });
  });
});

describe('认证环境模式门禁', () => {
  it('默认和显式生产配置必须走 JWT，trusted-headers 仅在显式选择时启用', async () => {
    await expect(createAuthenticatorFromEnvironment({
      CBW_AUTH_ISSUER: 'issuer',
      CBW_AUTH_AUDIENCE: 'audience',
      CBW_AUTH_JWKS_FILE: 'missing-jwks.json',
    })).rejects.toMatchObject({ code: 'AUTHENTICATION_CONFIGURATION_INVALID' });

    await expect(createAuthenticatorFromEnvironment({
      CBW_AUTH_MODE: 'jwt',
      CBW_AUTH_ISSUER: 'issuer',
      CBW_AUTH_AUDIENCE: 'audience',
      CBW_AUTH_JWKS_FILE: 'missing-jwks.json',
    })).rejects.toMatchObject({ code: 'AUTHENTICATION_CONFIGURATION_INVALID' });

    await expect(createAuthenticatorFromEnvironment({ CBW_AUTH_MODE: 'trusted-headers' }))
      .resolves.toMatchObject({ mode: 'trusted-headers' });
    await expect(createAuthenticatorFromEnvironment({ CBW_AUTH_MODE: 'unknown' }))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_CONFIGURATION_INVALID' });
  });

  it('trusted-headers 身份头拒绝 CR/LF、超长身份和注入式角色值', async () => {
    const development = new TrustedHeaderAuthenticator();
    await expect(development.authenticate({
      'x-principal-id': 'attacker\nforged',
      'x-principal-roles': 'analyst',
    })).rejects.toMatchObject({ code: 'AUTHENTICATION_INVALID' });
    await expect(development.authenticate({
      'x-principal-id': 'a'.repeat(257),
      'x-principal-roles': 'analyst',
    })).rejects.toMatchObject({ code: 'AUTHENTICATION_INVALID' });
    await expect(development.authenticate({
      'x-principal-id': 'attacker',
      'x-principal-roles': 'analyst\r\nmodel_designer',
    })).rejects.toMatchObject({ code: 'AUTHENTICATION_INVALID' });
  });
});
