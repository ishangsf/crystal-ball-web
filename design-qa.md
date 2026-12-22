# Design QA: certainty-range histogram coloring

- Source visual truth: `C:\Users\feng2\AppData\Local\Temp\codex-clipboard-7566cc56-9722-4e9c-b7b2-c90cf5ac6349.png`
- Browser-rendered implementation: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\certainty-range-color-split-implementation.png`
- Full-view comparison: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\certainty-range-color-design-qa-comparison.png`
- Source pixels: `684 × 470` at the supplied raster density.
- Implementation pixels/CSS size: `1040 × 760` at browser device scale 1; captured from the chart dialog in the Codex in-app browser.
- Normalization: both images were scaled into equal-width `1040 px` comparison panels without cropping the functional chart area. Native window chrome and dataset-specific axis values were treated as intentional context differences.
- State: Forecast → Frequency → Column → Crystal Ball 11.1 compatibility profile; lower certainty bound `0.06`, upper bound `∞`; 1,000 completed trials.

## Full-view comparison evidence

The combined image shows the task-critical Oracle behavior in both panels: observations below the finite certainty minimum use a warm red/orange fill, observations inside the selected interval use blue, the certainty boundary is visible, and the opposite endpoint remains unbounded. The current application retains its existing GJB 5000B shell and content hierarchy instead of cloning Oracle's native window frame.

## Focused region comparison evidence

The histogram/threshold region was inspected at original implementation resolution. Browser DOM evidence for the same state reported 25 fully inside bars, 24 outside bars, one partial bar, and 25 blue inside overlays. Computed fills were `rgb(25, 50, 235)` for inside and `rgb(224, 111, 61)` for outside. The partial overlay edge uses the same data-to-x projection as the dashed certainty boundary, then intersects that coordinate with the original bar rectangle.

## Required fidelity surfaces

- Fonts and typography: application typography remains consistent with the existing product; Oracle's native Windows font rendering is an intentional P3 difference.
- Spacing and layout rhythm: certainty inputs remain above the chart and preserve the existing modal rhythm; no clipping or layout regression was observed at the default viewport.
- Colors and tokens: the two semantic states are visually distinct and match the reference meaning—blue inside, warm red/orange outside—with sufficient contrast against the off-white plot.
- Image/asset quality: the chart remains vector SVG with finite geometry; no raster placeholder or replacement asset was introduced.
- Copy/content: the Chinese certainty bounds, percentage, and hit count remain readable and update from the same current-run data as the colors.

## Findings and comparison history

1. P1 — initial implementation did not recolor histogram bars after changing the certainty range. Fixed by adding explicit inside/outside bar states and an inside overlay for a partially intersected bin.
2. P1 — the first partial-bin overlay used the visible bar width (`distributionWidth - 1`) while the boundary line used full data-space width, producing an approximately `0.5 px` mismatch. Fixed by projecting the certainty value with the shared global data-to-x geometry and intersecting it with the unchanged bar rectangle.
3. Post-fix evidence: at `0.06 ≤ X ≤ ∞`, the browser reported probability `0.53`, hit count `530`, two computed fill colors, and exactly one partial bin. Pressing `ArrowRight` on the lower handle changed the bound to `0.0611`, the hit count to `501`, and the outside/partial classification immediately. No console errors were recorded.
4. Remaining P3: Oracle's native window chrome, dataset, font antialiasing, and exact RGB values differ from the web application. These do not change certainty membership, data geometry, or interaction behavior.

## Final result

final result: passed

---

# Design QA: Crystal Ball ribbon density and hierarchy

- Source visual truth: `C:\Users\feng2\AppData\Local\Temp\codex-clipboard-f877ebaf-90e3-40c2-81aa-4660d76485dc.png`
- Browser-rendered implementation: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\ribbon-density-implementation-final.png`
- Focused implementation crop: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\ribbon-density-implementation-crop.png`
- Combined comparison: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\ribbon-density-design-qa-comparison.png`
- Source pixels: `1214 x 132`; implementation full capture: `1215 x 914`; focused implementation crop: `1214 x 132`.
- CSS viewport and density: `1215 x 914` CSS pixels at device scale 1. The implementation was cropped from y=34 through y=166 to align the tab-and-ribbon region with the supplied source; neither ribbon was rescaled.
- State: desktop GJB 5000B workbook, Crystal Ball tab active, server mode idle, disabled run controls visible.

## Full-view comparison evidence

The equal-size combined comparison shows the original ribbon at left and the revised ribbon at right. The original five groups used generic widths that were narrower than their child commands, so the four-command Definition group and five-command Run group painted into adjacent groups. The revised layout keeps all five groups in the same order and retains the existing Office-style shell, while giving each group a width based on its command count.

## Focused region comparison evidence

The ribbon is the supplied source's complete visible subject, so the normalized `1214 x 132` crop is also the focused comparison. Browser geometry at the target viewport recorded a `1215 px` ribbon client width and scroll width, group widths `266 / 306 / 218 / 318 / 80`, and no command with `scrollWidth > clientWidth`. The command labels, two-line supporting copy, group captions, separators, disabled states, and split affordance were inspected at native resolution.

## Required fidelity surfaces

- Fonts and typography: the existing Segoe UI / Microsoft YaHei stack is retained. Primary labels use 12 px semibold text, supporting copy uses 10 px at 12 px line height with a two-line clamp, and group captions remain 11 px. “时间序列预测” is visually shortened to “时间序列” to avoid ellipsis, while its accessible name remains `时间序列预测，预测工作流`.
- Spacing and layout rhythm: the ribbon grows from 92 to 98 px to give two-line descriptions sufficient height. Definition, Run, Analysis, Tools, and Help use independent 4/5/3/4/1-column grids. Below the target width the ribbon scrolls horizontally rather than overlapping persistent commands.
- Colors and visual tokens: the existing white/soft-grey shell and teal command accent are preserved. Disabled commands now use a restrained neutral surface and consistent muted label/icon contrast; hover and focus-visible behavior remains tied to existing tokens.
- Image quality and asset fidelity: no raster asset or replacement icon was introduced. Existing Lucide vector icons remain sharp, are decorative to assistive technology, and inherit the existing teal/disabled colors.
- Copy and content: every command, group, action, tooltip, and full accessible label is retained. Only the visible time-series label is shortened because its supporting line already communicates “预测工作流”.

## Findings and comparison history

1. P1 — Definition and Run child commands exceeded their generic group widths, visibly colliding with neighboring labels and making targets hard to distinguish. Fixed with command-count-specific grid tracks and fixed flex bases; post-fix browser geometry reports no button overflow.
2. P2 — single-line supporting copy and the long time-series title clipped at the 1214 px target width. Fixed with a reserved two-line description area and a shorter visible title backed by the unchanged accessible name.
3. P2 — command hierarchy was weak because primary and supporting labels had similar weight, while disabled controls looked like faded live controls. Fixed with semibold primary labels, smaller muted supporting copy, and a quiet disabled surface.
4. Post-fix interaction evidence: More Tools opened and closed from the revised ribbon; the shortened Time Series entry opened the Time Series Predictor dialog through its full accessible name. Browser logs contained zero errors and zero warnings.
5. Automated evidence: 63 tests passed across the ribbon contract, application, and chart/predictor regressions; ESLint and the production TypeScript/Vite build passed. Vite retains the repository's existing large-chunk advisory.
6. Remaining P3: the extra 6 px ribbon height slightly reduces the workbook's vertical canvas, an intentional trade-off for legible two-line status copy. Very narrow viewports use horizontal scrolling rather than a collapsed command menu.

## Final result

final result: passed

---

# Design QA: control-panel minimal console redesign

- Selected visual truth: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-minimal-console.png`
- Browser-rendered implementation: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-implementation-final.png`
- Full-view comparison: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-design-qa-comparison-final.png`
- Focused comparisons: `control-panel-design-qa-comparison-final-top.png` and `control-panel-design-qa-comparison-final-bottom.png` in the same artifact directory.
- Mobile evidence: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-mobile-480.png`
- Source pixels: `1159 x 1358`; implementation capture: `900 x 1041`; mobile capture: `600 x 1125`.
- Normalization: source and implementation were proportionally fitted into equal-width `1159 px` panels on a `2350 x 1358` comparison canvas. No control-panel content was cropped.
- State: completed Monte Carlo run with seed `999`, result `5,000 / 5,000`, 100% progress, expanded statistics, and the control panel opened from the View tab.

## Full-view comparison evidence

The final paired comparison shows the selected deep-navy/teal console direction and the rendered application in the same state. The implementation matches the reference hierarchy: branded modal header, prominent completion hero, seed badge, continuous progress bar, two-column run details, four equal action buttons, disclosure row, four summary metrics, and the preferences footer. The modal is `720 x 833` CSS pixels in the desktop browser state, giving an aspect ratio of `0.864` versus the source ratio of `0.853`.

## Focused region comparison evidence

The top comparison was inspected for title/icon proportions, hero copy, badge legibility, progress geometry, and data-row alignment. The bottom comparison was inspected for button sizing, disabled-state contrast, disclosure affordance, metric dividers, and the settings footer. The final browser capture contains the complete `Seed: 999` text and uses the matching gear icon. The orange close-button outline is the application's intentional `:focus-visible` accessibility state, not a persistent decoration.

## Required fidelity surfaces

- Typography: 14 px minimum body copy, 28 px completion heading, 16 px detail values, and 18 px desktop button labels; the original small menu strip was removed.
- Spacing/layout: desktop modal widened to 720 px, controls remain on one row, and all reference sections fit without internal horizontal overflow.
- Colors/tokens: deep navy text, restrained teal emphasis, pale blue-green surfaces, fine grey dividers, and muted disabled states match the selected direction.
- Icons/assets: existing Lucide vector icons are used for functional controls; no placeholder, emoji, CSS-art, or raster UI asset was introduced.
- Responsive behavior: at a 480 CSS-pixel viewport, details and actions collapse to one column, the panel reports no horizontal overflow, and vertical scrolling keeps all controls reachable.
- Interaction/accessibility: rerun, step, stop, reset, statistics disclosure, and preferences entry retain working callbacks; progressbar semantics, `aria-expanded`, disabled states, keyboard focus, and reduced-motion behavior were verified.

## Findings and comparison history

1. P1 - the first implementation retained a narrow 560 px modal, causing a taller-than-reference proportion and primary-button wrapping. Fixed by scoping the control-panel modal to 720 px while keeping the small-screen cap.
2. P1 - the seed badge truncated its value. Fixed by removing the desktop maximum width and preventing the badge from shrinking; the final browser geometry shows the complete label.
3. P2 - the footer used a sliders-style icon while the selected visual used a gear. Fixed by switching to the existing `Settings` icon.
4. Post-fix browser evidence: disclosure collapse/expand and preferences opening were exercised, desktop and 480 px layouts were measured, and the console reported zero errors and zero warnings.
5. Automated evidence: 60 Vitest checks passed across the redesign contract, component, and application suites; ESLint, TypeScript compilation, and the Vite production build passed. Vite still reports the repository's existing large-chunk advisory, which is unrelated to this visual change.

## Final result

final result: passed

---

# Design QA: non-overlapping mean marker

- Source visual truth (reported defect): `C:\Users\feng2\AppData\Local\Temp\codex-clipboard-7c7b698c-9d32-4aa5-922b-ee74272b2b70.png`
- Oracle reference capture: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\gjb5000b-oracle-window-charts\run-a\frequency-column.png`
- Browser-rendered implementation: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\mean-marker-external-readout-implementation.png`
- Combined comparison: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\mean-marker-no-overlap-design-qa-comparison.png`
- Source pixels: reported defect `601 × 299`; Oracle reference `710 × 475`.
- Implementation pixels/CSS size: `1999 × 1125` at browser device scale 1; default application viewport with the chart dialog scrolled to include the complete SVG and its external legend.
- Normalization: the three native rasters were proportionally fitted into equal-width `600 px` comparison panels without cropping their task-critical chart regions.
- State: GJB 5000B forecast → Frequency → Column → Crystal Ball 11.1 compatibility profile → Percentage labels → mean marker enabled; 1,000 completed trials, seed 999.

## Full-view comparison evidence

The combined image records the original obstruction, the real Oracle forecast reference, and the corrected web implementation. Oracle places a labelled mean marker inside the plot. The corrected application retains the Oracle-like mean line but moves the numeric readout below the SVG, satisfying the user's stricter non-overlap requirement while preserving the current product shell.

## Focused region comparison evidence

The corrected SVG was inspected in the in-app browser. With the option disabled by default it reported `data-mean-marker-visible="false"` and contained neither marker nor readout. After enabling the option, the marker group contained only `<title>` and `<line>`; it contained zero `<rect>` and zero `<text>` elements. The external readout displayed `平均值 = 6.07%`. Browser geometry reported the SVG bottom at `812.93 px` and the readout top at `873.52 px`, with no rectangle intersection.

## Required fidelity surfaces

- Marker behavior: opt-in, current-result only, and available only for Forecast/Assumption distribution views that can render a valid result.
- Plot fidelity: the mean line uses the same finite data-to-x projection as the histogram, but no box or text occupies the plot.
- Copy/content: default profile uses `均值`; Oracle compatibility profile uses `平均值`; percentage formatting remains profile-aware.
- Accessibility: the checkbox has the explicit name `显示均值标记`; the SVG line retains a title and image label; the visible numeric value remains available outside the SVG.
- State persistence: the toggle state is included in the development acceptance raster signature so enabled and disabled states cannot share stale evidence.

## Findings and comparison history

1. P1 — the initial implementation rendered the mean label box unconditionally, covering histogram columns. Fixed by making the marker opt-in and defaulting it to hidden.
2. P1 — an intermediate opt-in implementation still rendered the label box inside the SVG. Fixed by removing all SVG mean rectangles/text and moving the readout into the legend below the plot.
3. Post-fix browser evidence: default state had zero marker/readout nodes; enabled state had one line-only marker, `平均值 = 6.07%` outside the SVG, and no geometric overlap. No browser console errors were recorded.
4. Intentional difference: Oracle's captured forecast window keeps its mean label inside the plot. The application deliberately improves placement to meet the user's explicit non-overlap requirement; this is not claimed as pixel-identical Oracle rendering.

## Final result

final result: passed

---

# Design QA: compact control-panel scale correction

- User feedback source: `C:\Users\feng2\AppData\Local\Temp\codex-clipboard-2fc728ab-af99-4ad1-8380-d81e440fbbba.png`
- Retained visual direction: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-minimal-console.png`
- Browser-rendered dialog: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-compact-dialog-final.png`
- Normalized desktop implementation: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-compact-desktop-normalized.png`
- Before/after full-view comparison: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-compact-before-after-final.png`
- Focused design comparison: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-compact-design-comparison.png`
- Mobile evidence: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-compact-mobile.png`
- Source pixels: `1912 x 914`; rendered dialog pixels: `775 x 857`, representing `620 x 685.5` CSS pixels at browser `devicePixelRatio 0.8`.
- Desktop browser state: `2390 x 1125` CSS pixels at `devicePixelRatio 0.8`; the full-view implementation was downsampled to `1912 x 900` and padded to `1912 x 914` for equal-canvas comparison with the supplied screenshot.
- State: completed Monte Carlo run, seed `999`, result `5,000 / 5,000`, expanded statistics, View-tab control panel.

## Full-view comparison evidence

The before/after comparison directly addresses the supplied problem state. The original 720 px-wide panel occupied roughly 38% of the 1912 px workspace and nearly the entire visible height. The corrected 620 px-wide panel occupies roughly 32% of the workspace and renders at about 685 px tall, restoring visible spreadsheet context on all sides. The modal remains centered and the status hierarchy is still immediately readable.

## Focused region comparison evidence

The retained visual-direction comparison shows that compacting did not discard the selected navy/teal console language: header identity, completion hero, seed badge, progress, paired details, four actions, statistics disclosure, metric strip, and preferences footer remain aligned with the mock. The final browser capture preserves the complete `Seed: 999` label, one-row desktop actions, and clear disabled-state contrast.

## Required fidelity surfaces

- Fonts and typography: desktop body baseline is 13 px, modal title 20 px, completion heading 24 px, and actions 15 px. This is one scale step above the surrounding dense spreadsheet chrome without reading as a separate presentation surface.
- Spacing and layout rhythm: modal width is 620 px with a 72 px shell header; hero padding, detail rows, buttons, disclosure, metrics, and footer spacing were reduced together so density remains internally consistent.
- Colors and visual tokens: the existing deep navy, teal emphasis, pale blue-green status surfaces, grey dividers, and focus-visible orange outline are unchanged.
- Image quality and assets: all functional marks remain library-provided vector icons; no placeholder, raster UI art, CSS drawing, or replacement asset was introduced.
- Copy and content: all application labels, result values, sampling method, version, statistics, and preferences text remain complete and unchanged.

## Responsive, interaction, and console evidence

- At a `480 x 900` CSS viewport, the dialog measured `464 x 884` CSS pixels; dialog and panel `clientWidth` equalled `scrollWidth`, so there was no horizontal overflow. Detail rows and action buttons resolved to one column and the modal body retained vertical scrolling.
- The `更多统计` control was collapsed and expanded, with `aria-expanded` and the metric group updating correctly.
- `运行偏好` opened the preferences dialog, which was closed before restoring the control-panel preview.
- Browser logs contained zero errors and zero warnings after the hot update and interaction checks.

## Findings and comparison history

1. P1 - the prior 720 x about 835 px panel dominated the spreadsheet workspace and felt visually disconnected from the desktop shell. Fixed by reducing the scoped modal to 620 px wide with a 700 px cap; the completed expanded state now measures about 620 x 685 px.
2. P2 - the previous 28 px completion heading, 18 px actions, 78 px status mark, 52 px controls, and broad 40 px gutters amplified the oversized impression. Fixed by reducing the hierarchy to 24 px, 15 px, 64 px, 44 px, and 28 px gutters respectively.
3. Post-fix automated evidence: 60 Vitest checks passed across the compact redesign contract, components, and application suites; ESLint, TypeScript compilation, and the Vite production build passed. Vite retains the repository's existing large-chunk advisory, unrelated to this styling correction.
4. Remaining P3: the compact panel intentionally stays slightly larger than ordinary utility dialogs because it contains live run status and four primary controls. This maintains readability while no longer covering most of the workbook.

## Final result

final result: passed

---

# Design QA: control-panel typography alignment

- User-reported problem reference: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-compact-dialog-final.png`
- Browser-rendered implementation: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-font-aligned-dialog-final.png`
- Same-scale comparison: `C:\Users\feng2\Documents\ChatGPT\Crystal Ball WebIntegration\artifacts\product-design\control-panel-font-aligned-comparison.png`
- Source pixels: `775 x 857`; implementation pixels: `775 x 837`.
- CSS size/density: both captures represent the same 620 px-wide dialog at browser `devicePixelRatio 0.8`; the final completed state measured `620 x 669.6` CSS pixels.
- Browser viewport: `985 x 1140` CSS pixels at `devicePixelRatio 0.8`.
- State: completed Monte Carlo run, seed `999`, result `5,000 / 5,000`, expanded statistics, View-tab control panel.

## Full-view comparison evidence

The same-scale side-by-side comparison keeps the shell, section order, actions, colors, and 620 px width fixed so the typography change can be judged directly. The updated panel reads as part of the surrounding dense desktop application rather than an enlarged presentation card. No content wraps, clips, or disappears, and the final panel is 20 raster pixels shorter as a natural result of the tighter type metrics.

## Focused region comparison evidence

The full dialog is itself the focused component capture, and all task-critical text is readable at original resolution. Browser-computed values were inspected for every visible typography tier: body `12px`, hero `21px`, supporting line `12px`, badge `13px`, progress `15px`, detail labels/values `12px/13px`, actions/disclosure/preferences `13px`, and metric labels/values `11px/16px`. The surrounding application measured body/formula/navigator `13px`, ribbon labels `12px`, and status bar `11px`, confirming that the panel's ordinary content now sits inside the same range. The complete `Seed: 999` badge and all two-column detail values remained untruncated.

## Required fidelity surfaces

- Fonts and typography: the content now follows the application's 11–13 px utility-text rhythm; only the completion heading and primary metric numerals retain controlled emphasis.
- Spacing and layout rhythm: the 620 px shell, header, gutters, section ordering, and control heights remain unchanged; smaller type reduces visual weight without reopening the earlier size problem.
- Colors and visual tokens: navy/teal hierarchy, pale status surfaces, grey dividers, disabled contrast, and focus-visible treatment are unchanged.
- Image quality and assets: existing vector icons remain intact and sharp; no asset substitution or code-drawn replacement was introduced.
- Copy and content: all status, trial, result, sampling, version, metric, control, and preference labels remain complete.

## Responsive, interaction, and console evidence

- The completed run and View-tab control-panel launch were exercised after the CSS hot update.
- Browser geometry reported dialog `clientWidth == scrollWidth` and panel `clientWidth == scrollWidth`, confirming no desktop horizontal overflow.
- Browser logs contained zero errors and zero warnings.
- The existing 480 px single-column and reduced-motion rules remain in place; the regression suite covers the revised desktop hierarchy and verifies that both responsive and reduced-motion contracts remain present.

## Findings and comparison history

1. P2 - the prior compact panel still used a 13 px body, 14/15 px detail text, 15 px controls, and 19 px metric values, making the content visibly larger than the surrounding application. Fixed by aligning ordinary content to 11–13 px and reserving 15–21 px only for progress and top-level status emphasis.
2. P2 - mobile overrides retained 15 px controls even after desktop typography was reduced. Fixed by reducing mobile controls to 14 px while preserving 44 px touch targets.
3. Post-fix automated evidence: 60 Vitest checks passed across the typography contract, components, and application suites; ESLint, TypeScript compilation, and the Vite production build passed. Vite's existing large-chunk advisory remains unrelated to this change.
4. Remaining P3: the 20 px modal title belongs to the shared shell rather than the content panel and remains unchanged, preserving dialog identification and consistency with other prominent modal headers.

## Final result

final result: passed
