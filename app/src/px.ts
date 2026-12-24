// Preact 11 no longer turns a bare number in an inline style into pixels: `{ height: 120 }` was
// silently dropped, so gaps, widths and heights written that way never applied. This puts the
// unit back for every style object, once, before anything renders.
import { options } from 'preact'

const UNITLESS = /^(--|opacity$|flex$|flexGrow$|flexShrink$|fontWeight$|lineHeight$|zIndex$|order$|zoom$|aspectRatio$|gridColumn|gridRow|gridArea$|scale$|fillOpacity$|strokeOpacity$|stopOpacity$|tabSize$|columnCount$|WebkitLineClamp$|lineClamp$)/

const next = options.vnode
options.vnode = (v) => {
  const s = (v.props as { style?: unknown } | null)?.style
  if (s && typeof s === 'object') {
    const o = s as Record<string, unknown>
    for (const k in o) if (typeof o[k] === 'number' && o[k] !== 0 && !UNITLESS.test(k)) o[k] = `${o[k]}px`
  }
  next?.(v)
}
