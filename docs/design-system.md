# Design system

How the client's look is built and kept consistent. The app is Hebrew, right-to-left and light
only. Every rule below is enforced by lint, so this page describes what CI already holds.

## Tokens

All design values are CSS custom properties named `--wf-*`, in
[`client/src/styles/tokens.css`](../client/src/styles/tokens.css). Components read `var(--wf-*)`
and never repeat a raw value. A value becomes a token only when it repeats across the app with a
shared role; a one-off stays in its component.

| Scale | Tokens |
|---|---|
| Colour | Page, surfaces, borders, field fill; ink text in three strengths; the accent is the ink itself. Four status pairs (text and fill): neutral, success, warn, danger. Chart colours and the scrim. |
| Type | Rubik only, with tabular figures. Sizes 12, 13, 15 (body), 16, 17, 24, 30 and 44px; weights 400, 500, 600 and 700. |
| Space | Layout level only: page gutter 24 (16 on a phone), card padding 24 (18 compact), section and grid gaps 20, control padding. Spacing inside a component stays local. |
| Radius | 6, 10, 12 (buttons and fields), 16 (cards and dialogs), 20, 22 and a pill. |
| Other | Durations and easings, shadows (card, overlay, sheet, the capture button), control and bar heights, and the stacking layers (`--wf-z-*`). |

The PrimeNG preset maps PrimeNG's own design tokens to `var(--wf-*)`. Chart.js can't read
`var()`, so [`core/theme/theme-tokens.ts`](../client/src/app/core/theme/theme-tokens.ts) reads
the token values for the chart theme.

The global stylesheet ([`styles/index.css`](../client/src/styles/index.css)) has three cascade
layers: a Preflight reset, PrimeNG, then the tokens and the global `.wf-*` primitives (`.wf-btn`,
`.wf-input`, `.wf-surface`, `.wf-table`, `.wf-tag`, `.wf-segmented` and others).

## Shared UI

Display-only components in `client/src/app/shared/ui`. They take `input()`s, emit `output()`s, are
`OnPush` and import no data or feature code.

- `wf-dialog`: the modal dialog and the side sheet, on the native `<dialog>`.
- `app-bottom-sheet`: the phone's bottom sheet, also on `<dialog>`.
- `app-confirm-dialog`: a confirm and a cancel button on `wf-dialog`.
- `app-menu`: a popup menu under its trigger, with WAI-ARIA keyboard support.
- `app-field`: a form field's label, hint, mark, help line, error and warnings around a projected control.
- `app-alert`: an inline banner for an error or a success.
- `app-toast-host` and `ToastService`: the app's toasts.
- `app-page-state`: loading, empty and error states, in four layouts.
- `app-status-pill`: a status in one of the four status colours.
- `app-chip`: a small neutral mark, such as "from the document".
- `app-collapsible-area`: an area that opens and closes and remembers it during the visit.
- `app-chart`: a Chart.js chart that takes its colours and font from the tokens.
- `app-empty-illustration`: the line drawings of empty states.
- `app-brand`: the logo and the app's name.

## Native First

A new piece of UI uses the first of these that fits:

1. a `.wf-*` primitive or a component in `shared/ui`;
2. a new native element (`<dialog>`, `<select>`, `<details>`, plain buttons);
3. a library component, only when it adds real value we don't want to build ourselves.

**PrimeNG** stays for three components: `select` (search and overlay), `datepicker` and `toast`,
plus its `api` and `config` modules. Any other `primeng/*` import fails lint. PrimeNG is styled
only through its preset ([`core/theme/app-preset.ts`](../client/src/app/core/theme/app-preset.ts))
or `pt`. What the preset can't express goes in `styles/primeng-residual.css`, one commented rule at
a time. `::ng-deep` is not allowed.

The other libraries are Chart.js (behind `app-chart`), PrimeIcons, the Rubik font, the SignalR
client, and ExcelJS with file-saver for the period export.

### Adding a library

1. Show in the PR why a primitive, `shared/ui` or a native element isn't enough. A short ADR in
   the PR description: the need, the options, the cost in size, accessibility and RTL.
2. Say in the PR that a package was added.
3. For a PrimeNG module, add it to `PRIMENG_PERMANENT` in `client/eslint.config.js`.
4. Style it with the preset or `pt` and the `--wf-*` tokens, never by reaching into its DOM.
5. Wrap it in `shared/ui` only if more than one screen needs the same setup.

## The lint rules

Both linters run in CI, and every rule is an error. Code that has to break a rule says so on the
line before, with a reason: `/* stylelint-disable-next-line <rule> -- <reason> */` or
`// eslint-disable-next-line <rule> -- <reason>`.

**Stylelint** (`client/stylelint.config.mjs`, on `stylelint-config-standard`):

- no raw colour outside a custom property;
- `font-size`, `border-radius`, `z-index`, `box-shadow` and durations take a token;
- font weights and transitions take a `--wf-weight-*`, `--wf-duration-*` or `--wf-ease*` token;
- no `::ng-deep` and no `!important`;
- logical properties (`margin-inline-start`, `inset-block-end`) instead of left and right, for RTL.

**ESLint** (`client/eslint.config.js`, with angular-eslint and typescript-eslint):

- the PrimeNG allow-list above;
- import boundaries: `core` imports no feature or shared code, a feature imports no other feature,
  `shared/ui` imports no data code, and nothing imports the dev-only `/dev/ui` gallery;
- `shared/ui` components are `OnPush`;
- built-in control flow (`@if`, `@for`) and `inject()`;
- the template accessibility rules;
- no Hebrew text in a template or a string literal: the wording lives in
  `core/copy/he.ts`. The rule is local, in `client/eslint-rules/`, with its own tests.

## Breakpoints

| Name | Width | Where |
|---|---|---|
| Phone | below 768px: `(max-width: 767.98px)` | `PHONE_QUERY` in `layout/shell/device.ts` |
| Tablet | 768 to 1023px | between the two queries |
| Desktop | 1024px and up: `(min-width: 1024px)` | `DESKTOP_QUERY` |

The CSS writes the same ranges in range syntax, `(width <= 767.98px)` and `(width >= 1024px)`,
which Stylelint asks for.

The invoice screen uses one more query, `SHEET_QUERY` in `features/invoice/pages/invoice-page.ts`:
a phone, or a short screen below desktop width (`SHORT_QUERY`,
`(max-width: 1023.98px) and (max-height: 559.98px)`: a phone on its side). It decides when the invoice fields open in a bottom sheet. Its CSS twin is
in `shared/ui/field/field.css`; keep the two equal.

A component may add a breakpoint of its own for its own layout: 340, 370, 400, 480, 640, 1280
and 1440 today.
