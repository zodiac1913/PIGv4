# sml-auto-complete

This document explains how to use the `sml-auto-complete` web component, with emphasis on standalone/lone action mode.

## Purpose

`sml-auto-complete` supports two common patterns:

1. Facade mode inside `sml-input`
2. Standalone mode as a direct page element

It now also supports a standalone action pattern (`data-lone="true"`) with an integrated label + input + go button layout.

## Required Attributes

- `id`: unique element id
- `data-cc-property`: bound property name
- `data-api`: API endpoint used for lookup

## Common Optional Attributes

- `data-label`: label text; `-n` omits the component's label (including in lone mode).
  The input keeps an accessible name from its enclosing form-field label, title,
  or bound property.
- `data-full="true"`: adds `flex-column` and `w-100` to the component's immediate
  child wrapper so the input can fill the available width.
- `data-api-value`: result property used for visible option text
- `data-api-id`: result property used as selected id/value
- `data-placeholder`: search input placeholder
- `data-min-chars`: minimum chars before searching (default: `3`)
- `data-select-type`: `single` or `multiple`
- `data-api-filters-up`: comma-delimited list of filter properties to send with search payload
- `data-api-props-down`: requested/propagated property mapping for dependent fields

### Configurer user name display

`/Configurer/ApiSearchUsers` accepts an optional `nameOrder` query parameter.
It changes `displayName`, not search matching or last-name/first-name sorting.
The response still contains `userIdentifier` and `displayName`.

The POST body's optional `requestedProperties` accepts a string array or a
comma-separated string. Only the requested additional fields are returned:
`email` and `phone` (the employee's work phone). Property names are case-sensitive
camelCase. Missing contact values are empty strings so a selection clears old
contact values. Unknown fields or invalid request shapes return HTTP 400; omitted,
null, or empty requests retain the original two-field response. Additional fields
must be added explicitly to the endpoint's allowlist and response projection;
requests cannot select arbitrary employee properties.

For example:

```html
data-api-props-down='{"UserName":"displayName","Email":"email","Phone":"phone"}'
```

Mapping keys identify target fields, which need matching `data-sml-property`
(or `data-cc-property`) attributes. Mapping values identify API response fields.

Build a style from any nonrepeating sequence of these single-letter tokens:
`F` = first name, `M` = full middle name, `I` = middle initial,
`L` = last name, and `U` = username/logon name. Values are case-insensitive.

| `nameOrder` | Example |
| --- | --- |
| `LFU` (default) | `Doe, Jane (jdoe)` |
| `FML` | `Jane Ann Doe` |
| `LFM` | `Doe, Jane Ann` |
| `FIL` | `Jane A Doe` |
| `LFI` | `Doe, Jane A` |
| `LIF` | `Doe, A Jane` |
| `LF` | `Doe, Jane` |
| `FMIL` | `Jane Ann A Doe` |
| `U` | `jdoe` |

For example, use `data-api="/Configurer/ApiSearchUsers?nameOrder=FIL"`.
A leading `L` gets a comma when the last name and another requested value are
present; other values are space-separated. `I` has no period, and `U` is
parenthesized unless it is the only requested token. Missing or blank values are
omitted without extra separators.

Previous abbreviations are not compatibility aliases: use `LFU` instead of
`LFUN`, `FIL` instead of `FMI`, `LFI` instead of `LFMI`, and `U` instead of `UN`.
`M` and `I` are independent tokens, so `FMI` now requests first name, full middle
name, and middle initial. Old codes containing `N`, unknown tokens, repeated
tokens, and empty values return HTTP 400. Callers without the parameter retain
the default `Doe, Jane (jdoe)` display.

## Lone Mode (Standalone Action)

Enable with:

- `data-lone="true"`

When enabled, the component renders an integrated standalone control with:

- left label
- autocomplete search input
- right Go button

### Lone Mode Attributes

- `data-lone-label`: label text shown on the left
- `data-lone-submit`: action target used when Go is clicked
- `data-lone-go`: text shown on the Go button
- `data-long-go`: alias supported for compatibility (same effect as `data-lone-go`)

### Submit Behavior

When Go is clicked in lone mode:

1. The component dispatches `sml-lone-submit` with selected details.
2. If `data-lone-submit` matches a global function name, that function is invoked.
3. Otherwise `data-lone-submit` is treated as URL.

URL handling:

- If URL contains `{id}`, it is replaced with selected id/value.
- If URL does not contain `{id}`, query params are appended:
  - `<property>=<value>`
  - `selectedId=<id>`
  - `selectedText=<text>`

## Emitted Events

- `sml-selected`: fired when a user selection is made
- `sml-lone-submit`: fired when lone-mode Go is clicked

### sml-lone-submit detail payload

- `submitAction`
- `value`
- `text`
- `selectedId`
- `property`

## Example: Lone Proxy Picker

```html
<sml-auto-complete
  id="ProxySmlAutoComplete"
  data-cc-property="UserIdentifier"
  data-api="/Configurer/ApiProxyPick"
  data-api-value="moniker"
  data-api-id="userIdentifier"
  data-label="PROXY"
  data-lone="true"
  data-lone-label="PROXY"
  data-lone-submit="/Configurer/ProxyUser?id={id}"
  data-lone-go="Go">
</sml-auto-complete>
```

## Notes

- The Go button is only useful after a valid selection exists.
- If no value is selected, Go focuses the search input.
- Existing non-lone behavior remains unchanged.
