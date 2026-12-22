import { createPublicKey, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isPlatformRole, type PlatformRole, type TaskServicePrincipal } from '../src/platform';

export type AuthenticationMode = 'jwt' | 'trusted-headers';

export type AuthenticationErrorCode =
  | 'AUTHENTICATION_REQUIRED'
  | 'AUTHENTICATION_INVALID'
  | 'AUTHENTICATION_EXPIRED'
  | 'AUTHENTICATION_CONFIGURATION_INVALID';

export class AuthenticationError extends Error {
  constructor(readonly code: AuthenticationErrorCode, message: string) {
    super(message);
    this.name = 'AuthenticationError';
  }
}

export interface RequestAuthenticator {
  readonly mode: AuthenticationMode;
  authenticate(headers: Record<string, string | undefined>): Promise<TaskServicePrincipal>;
}

export type JwksDocument = {
  keys: Array<Record<string, unknown> & { kid?: unknown; kty?: unknown; alg?: unknown; use?: unknown }>;
};

export type JwtAuthenticatorOptions = {
  issuer: string;
  audience: string;
  jwks: JwksDocument;
  clock?: () => number;
  clockToleranceSeconds?: number;
};

type JwtHeader = {
  alg?: unknown;
  kid?: unknown;
  typ?: unknown;
};

type JwtClaims = {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  exp?: unknown;
  nbf?: unknown;
  iat?: unknown;
  name?: unknown;
  roles?: unknown;
  organizationId?: unknown;
};

export class LocalJwksJwtAuthenticator implements RequestAuthenticator {
  readonly mode = 'jwt' as const;
  private readonly issuer: string;
  private readonly audience: string;
  private readonly keys = new Map<string, ReturnType<typeof createPublicKey>>();
  private readonly clock: () => number;
  private readonly tolerance: number;

  constructor(options: JwtAuthenticatorOptions) {
    this.issuer = requireText(options.issuer, 'JWT issuer');
    this.audience = requireText(options.audience, 'JWT audience');
    this.clock = options.clock ?? (() => Math.floor(Date.now() / 1_000));
    this.tolerance = options.clockToleranceSeconds ?? 30;
    if (!Number.isSafeInteger(this.tolerance) || this.tolerance < 0 || this.tolerance > 300) {
      throw configurationError('JWT 时钟容差必须是 0 至 300 秒之间的整数。');
    }
    if (!options.jwks || !Array.isArray(options.jwks.keys) || !options.jwks.keys.length) {
      throw configurationError('本地 JWKS 必须包含至少一个密钥。');
    }
    for (const key of options.jwks.keys) {
      if (!key || typeof key !== 'object' || Array.isArray(key)) {
        throw configurationError('JWKS 中的每个密钥必须是 JSON 对象。');
      }
      const kid = typeof key.kid === 'string' ? key.kid.trim() : '';
      if (!kid) throw configurationError('JWKS 密钥必须包含非空 kid。');
      if (key.kty !== 'RSA' || (key.alg !== undefined && key.alg !== 'RS256') || (key.use !== undefined && key.use !== 'sig')) {
        throw configurationError(`JWKS 密钥“${kid}”必须是用于签名的 RS256 RSA 公钥。`);
      }
      if (this.keys.has(kid)) throw configurationError(`JWKS 密钥标识“${kid}”重复。`);
      try {
        this.keys.set(kid, createPublicKey({ key: key as JsonWebKey, format: 'jwk' }));
      } catch {
        throw configurationError(`JWKS 密钥“${kid}”不能转换为有效公钥。`);
      }
    }
  }

  async authenticate(headers: Record<string, string | undefined>): Promise<TaskServicePrincipal> {
    const authorization = headers.authorization?.trim();
    if (!authorization) throw new AuthenticationError('AUTHENTICATION_REQUIRED', '需要提供 Bearer 访问令牌。');
    const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
    if (!match) throw invalidAuthentication('Authorization 必须使用 Bearer 令牌。');
    return this.verifyToken(match[1]);
  }

  private verifyToken(token: string): TaskServicePrincipal {
    if (token.length > 16_384) throw invalidAuthentication('访问令牌长度超过安全限制。');
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => !part)) throw invalidAuthentication('访问令牌格式无效。');
    const header = parseJwtPart<JwtHeader>(parts[0], '令牌头');
    const claims = parseJwtPart<JwtClaims>(parts[1], '令牌声明');
    if (header.alg !== 'RS256') throw invalidAuthentication('访问令牌算法必须是 RS256。');
    if (header.typ !== undefined && header.typ !== 'JWT') throw invalidAuthentication('访问令牌 typ 必须是 JWT。');
    const kid = typeof header.kid === 'string' ? header.kid : '';
    const key = this.keys.get(kid);
    if (!key) throw invalidAuthentication('访问令牌引用了未知签名密钥。');

    const signature = decodeBase64Url(parts[2], '令牌签名');
    const validSignature = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, signature);
    if (!validSignature) throw invalidAuthentication('访问令牌签名无效。');

    const now = this.clock();
    if (!Number.isSafeInteger(now) || now < 0) throw configurationError('JWT 时钟必须返回非负 Unix 秒。');
    const expiresAt = requireNumericDate(claims.exp, 'exp');
    if (expiresAt <= now - this.tolerance) throw new AuthenticationError('AUTHENTICATION_EXPIRED', '访问令牌已过期。');
    if (claims.nbf !== undefined && requireNumericDate(claims.nbf, 'nbf') > now + this.tolerance) {
      throw invalidAuthentication('访问令牌尚未生效。');
    }
    if (claims.iat !== undefined && requireNumericDate(claims.iat, 'iat') > now + this.tolerance) {
      throw invalidAuthentication('访问令牌签发时间晚于当前时间。');
    }
    if (claims.iss !== this.issuer) throw invalidAuthentication('访问令牌签发方无效。');
    if (!matchesAudience(claims.aud, this.audience)) throw invalidAuthentication('访问令牌受众无效。');
    const subject = requireTextClaim(claims.sub, 'sub');
    const roles = readRoles(claims.roles);
    const displayName = claims.name === undefined ? undefined : requireTextClaim(claims.name, 'name');
    const organizationId = claims.organizationId === undefined ? undefined : requireTextClaim(claims.organizationId, 'organizationId');
    return { id: subject, roles, ...(displayName === undefined ? {} : { displayName }), ...(organizationId === undefined ? {} : { organizationId }) };
  }
}

export class TrustedHeaderAuthenticator implements RequestAuthenticator {
  readonly mode = 'trusted-headers' as const;

  async authenticate(headers: Record<string, string | undefined>): Promise<TaskServicePrincipal> {
    const id = headers['x-principal-id']?.trim();
    if (!id) throw new AuthenticationError('AUTHENTICATION_REQUIRED', '开发身份头 x-principal-id 不能为空。');
    assertSafeIdentityText(id, 'x-principal-id');
    const roles = (headers['x-principal-roles'] ?? '').split(',').map((role) => role.trim()).filter(Boolean);
    if (!roles.length || roles.some((role) => !isPlatformRole(role))) {
      throw invalidAuthentication('x-principal-roles 必须包含至少一个受支持角色。');
    }
    const encodedName = headers['x-principal-name']?.trim();
    let displayName: string | undefined;
    if (encodedName) {
      try {
        displayName = decodeURIComponent(encodedName).trim();
      } catch {
        throw invalidAuthentication('x-principal-name 必须是有效的 UTF-8 百分号编码。');
      }
      assertSafeIdentityText(displayName, 'x-principal-name');
    }
    return { id, roles: roles as PlatformRole[], ...(displayName ? { displayName } : {}) };
  }
}

export type AuthenticationEnvironment = Record<string, string | undefined>;

export async function createAuthenticatorFromEnvironment(environment: AuthenticationEnvironment): Promise<RequestAuthenticator> {
  const mode = environment.CBW_AUTH_MODE?.trim().toLowerCase() || 'jwt';
  if (mode === 'trusted-headers') return new TrustedHeaderAuthenticator();
  if (mode !== 'jwt') throw configurationError('CBW_AUTH_MODE 只能是 jwt 或 trusted-headers。');

  const issuer = requireEnvironment(environment.CBW_AUTH_ISSUER, 'CBW_AUTH_ISSUER');
  const audience = requireEnvironment(environment.CBW_AUTH_AUDIENCE, 'CBW_AUTH_AUDIENCE');
  const jwksPath = requireEnvironment(environment.CBW_AUTH_JWKS_FILE, 'CBW_AUTH_JWKS_FILE');
  let source: string;
  try {
    source = await readFile(jwksPath, 'utf8');
  } catch {
    throw configurationError('无法读取 CBW_AUTH_JWKS_FILE 指定的本地密钥文件。');
  }
  let jwks: unknown;
  try {
    jwks = JSON.parse(source);
  } catch {
    throw configurationError('本地 JWKS 文件不是有效 JSON。');
  }
  const tolerance = readOptionalInteger(environment.CBW_AUTH_CLOCK_TOLERANCE_SECONDS, 30, 'CBW_AUTH_CLOCK_TOLERANCE_SECONDS');
  return new LocalJwksJwtAuthenticator({ issuer, audience, jwks: jwks as JwksDocument, clockToleranceSeconds: tolerance });
}

export function authenticationStatus(error: AuthenticationError): number {
  return error.code === 'AUTHENTICATION_CONFIGURATION_INVALID' ? 500 : 401;
}

function parseJwtPart<T>(value: string, label: string): T {
  const decoded = decodeBase64Url(value, label).toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    throw invalidAuthentication(`${label}不是有效 JSON。`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalidAuthentication(`${label}必须是 JSON 对象。`);
  return parsed as T;
}

function decodeBase64Url(value: string, label: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw invalidAuthentication(`${label}不是有效 Base64URL。`);
  try {
    return Buffer.from(value, 'base64url');
  } catch {
    throw invalidAuthentication(`${label}不是有效 Base64URL。`);
  }
}

function matchesAudience(value: unknown, audience: string): boolean {
  return value === audience || (Array.isArray(value) && value.some((entry) => entry === audience));
}

function readRoles(value: unknown): PlatformRole[] {
  if (!Array.isArray(value) || !value.length || value.some((role) => !isPlatformRole(role))) {
    throw invalidAuthentication('访问令牌 roles 必须包含至少一个受支持角色。');
  }
  return [...new Set(value)] as PlatformRole[];
}

function requireNumericDate(value: unknown, claim: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw invalidAuthentication(`访问令牌 ${claim} 必须是非负 Unix 秒。`);
  }
  return value;
}

function requireTextClaim(value: unknown, claim: string): string {
  if (typeof value !== 'string' || !value.trim()) throw invalidAuthentication(`访问令牌 ${claim} 不能为空。`);
  assertSafeIdentityText(value.trim(), `访问令牌 ${claim}`);
  return value.trim();
}

function assertSafeIdentityText(value: string, field: string): void {
  if (!value || value.length > 256 || [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127;
  })) throw invalidAuthentication(`${field} 包含不安全字符或超过长度限制。`);
}

function requireText(value: string, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw configurationError(`${field} 不能为空。`);
  return value.trim();
}

function requireEnvironment(value: string | undefined, field: string): string {
  if (!value?.trim()) throw configurationError(`${field} 是 JWT 认证模式的必填项。`);
  return value.trim();
}

function readOptionalInteger(value: string | undefined, fallback: number, field: string): number {
  if (value === undefined || !value.trim()) return fallback;
  if (!/^\d+$/.test(value.trim())) throw configurationError(`${field} 必须是非负整数。`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw configurationError(`${field} 必须是非负安全整数。`);
  return parsed;
}

function invalidAuthentication(message: string): AuthenticationError {
  return new AuthenticationError('AUTHENTICATION_INVALID', message);
}

function configurationError(message: string): AuthenticationError {
  return new AuthenticationError('AUTHENTICATION_CONFIGURATION_INVALID', message);
}
