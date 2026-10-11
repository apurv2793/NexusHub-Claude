/* @ds-bundle: {"format":3,"namespace":"MANIFOLDDesignSystem_39eb33","components":[{"name":"Spine","sourcePath":"components/chrome/Spine.jsx"},{"name":"Badge","sourcePath":"components/core/Badge.jsx"},{"name":"Button","sourcePath":"components/core/Button.jsx"},{"name":"Card","sourcePath":"components/core/Card.jsx"},{"name":"CardSection","sourcePath":"components/core/Card.jsx"},{"name":"DataRow","sourcePath":"components/core/DataRow.jsx"},{"name":"EmptyState","sourcePath":"components/core/EmptyState.jsx"},{"name":"StateChip","sourcePath":"components/core/StateChip.jsx"},{"name":"StatusChip","sourcePath":"components/core/StatusChip.jsx"},{"name":"MetricGauge","sourcePath":"components/data/MetricGauge.jsx"},{"name":"ProductCard","sourcePath":"components/data/ProductCard.jsx"},{"name":"SignalCard","sourcePath":"components/data/SignalCard.jsx"}],"sourceHashes":{"components/chrome/Spine.jsx":"972c6c84c8a3","components/core/Badge.jsx":"157fac998a0c","components/core/Button.jsx":"61239cda20d5","components/core/Card.jsx":"8bcca5a0a566","components/core/DataRow.jsx":"5d88f73ce2b9","components/core/EmptyState.jsx":"90520df31067","components/core/StateChip.jsx":"52af03954093","components/core/StatusChip.jsx":"f3a4b3eebcda","components/data/MetricGauge.jsx":"670ba104eaef","components/data/ProductCard.jsx":"fdf6bbdcd91a","components/data/SignalCard.jsx":"2ccbbd097a40","ui_kits/manifold_forge/app.jsx":"125cebfd844a","ui_kits/manifold_forge/forge_screens.jsx":"8e9ce601fd13","ui_kits/yuga_sol/Sidebar.jsx":"72258c989511","ui_kits/yuga_sol/app.jsx":"fcf4e0aa1374","ui_kits/yuga_sol/screens.jsx":"f5cb2d93a513"},"inlinedExternals":[],"unexposedExports":[]} */

(() => {

const __ds_ns = (window.MANIFOLDDesignSystem_39eb33 = window.MANIFOLDDesignSystem_39eb33 || {});

const __ds_scope = {};

(__ds_ns.__errors = __ds_ns.__errors || []);

// components/chrome/Spine.jsx
try { (() => {
/**
 * Spine — the 32px global top bar (CDEO §5 / P1, J-bridge Pattern A).
 * The cross-app anchor: MANIFOLD mark · product switcher · D-tag (temporal
 * anchor) · alert count (attention anchor) · operator identity. One spine
 * across both products; no surface re-implements nav chrome.
 */
function Spine({
  product = 'YUGA·SOL',
  products = ['YUGA·SOL', 'MANIFOLD'],
  dTag = 'D-16',
  alerts = 0,
  operator = 'OPR-001',
  onSwitch
}) {
  const isForge = product === 'MANIFOLD' || product === 'FORGE';
  const accent = isForge ? 'var(--ot)' : 'var(--go)';
  const accentRgb = isForge ? 'var(--rgb-ot)' : 'var(--rgb-go)';
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 'var(--sp-4)',
      height: 32,
      padding: '0 var(--sp-4)',
      background: 'var(--bg)',
      borderBottom: '1px solid var(--b1)',
      fontFamily: 'var(--font-mono)',
      fontSize: 11,
      whiteSpace: 'nowrap'
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      fontWeight: 700,
      letterSpacing: '0.08em',
      color: 'var(--tx)'
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      color: 'var(--go)'
    }
  }, "\u2B21"), " MANIFOLD"), /*#__PURE__*/React.createElement("span", {
    onClick: onSwitch,
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      cursor: 'pointer',
      padding: '2px 8px',
      borderRadius: 4,
      color: accent,
      background: `rgba(${accentRgb}, 0.1)`,
      border: `1px solid rgba(${accentRgb}, 0.25)`,
      fontWeight: 700,
      letterSpacing: '0.06em'
    }
  }, product, " ", /*#__PURE__*/React.createElement("span", {
    style: {
      opacity: 0.6,
      fontSize: 8
    }
  }, "\u25BC")), /*#__PURE__*/React.createElement("span", {
    style: {
      width: 1,
      height: 16,
      background: 'var(--b1)'
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      color: 'var(--tx2)',
      letterSpacing: '0.06em'
    }
  }, dTag), /*#__PURE__*/React.createElement("span", {
    style: {
      width: 1,
      height: 16,
      background: 'var(--b1)'
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 5,
      color: alerts > 0 ? 'var(--am)' : 'var(--tx3)'
    }
  }, alerts > 0 && /*#__PURE__*/React.createElement("span", {
    style: {
      width: 6,
      height: 6,
      borderRadius: '50%',
      background: 'var(--am)'
    }
  }), alerts, " alert", alerts === 1 ? '' : 's'), /*#__PURE__*/React.createElement("span", {
    style: {
      marginLeft: 'auto',
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      color: 'var(--tx2)',
      letterSpacing: '0.06em'
    }
  }, operator, " ", /*#__PURE__*/React.createElement("span", {
    style: {
      opacity: 0.6,
      fontSize: 8
    }
  }, "\u25BC")));
}
Object.assign(__ds_scope, { Spine });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/chrome/Spine.jsx", error: String((e && e.message) || e) }); }

// components/core/Badge.jsx
try { (() => {
/**
 * Badge — signal-direction / regime micro-pill used across KARMA, VARA, registry.
 * Sharper than StatusChip: solid-ish tint with a directional arrow. The
 * finance layer's BUY / SELL / HOLD vocabulary.
 */
const TOKENS = {
  buy: {
    c: 'var(--gn)',
    rgb: 'var(--rgb-gn)',
    sym: '▲'
  },
  sell: {
    c: 'var(--fail)',
    rgb: 'var(--rgb-fail)',
    sym: '▼'
  },
  hold: {
    c: 'var(--am)',
    rgb: 'var(--rgb-am)',
    sym: '＝'
  },
  neutral: {
    c: 'var(--neutral)',
    rgb: 'var(--rgb-neutral)',
    sym: '·'
  },
  bull: {
    c: 'var(--gn)',
    rgb: 'var(--rgb-gn)',
    sym: '↗'
  },
  bear: {
    c: 'var(--fail)',
    rgb: 'var(--rgb-fail)',
    sym: '↘'
  },
  gold: {
    c: 'var(--go)',
    rgb: 'var(--rgb-go)',
    sym: ''
  },
  purple: {
    c: 'var(--ot)',
    rgb: 'var(--rgb-ot)',
    sym: ''
  }
};
function Badge({
  variant = 'neutral',
  children,
  showArrow = true,
  style
}) {
  const t = TOKENS[variant] || TOKENS.neutral;
  return /*#__PURE__*/React.createElement("span", {
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: 4,
      fontFamily: 'var(--font-mono)',
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
      padding: '2px 8px',
      borderRadius: 'var(--r-full)',
      color: t.c,
      background: `rgba(${t.rgb}, 0.12)`,
      border: `1px solid rgba(${t.rgb}, 0.3)`,
      whiteSpace: 'nowrap',
      ...style
    }
  }, showArrow && t.sym && /*#__PURE__*/React.createElement("span", {
    "aria-hidden": "true",
    style: {
      fontSize: '0.85em'
    }
  }, t.sym), children || variant.toUpperCase());
}
Object.assign(__ds_scope, { Badge });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/Badge.jsx", error: String((e && e.message) || e) }); }

// components/core/Button.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/**
 * Button — primary action control.
 * Gold = YUGA·SOL default; purple = MANIFOLD/Forge; ghost + danger for the rest.
 * Quiet, square-ish (r-md), mono-free label in Inter medium. No gradients.
 */
const VARIANTS = {
  primary: {
    background: 'var(--go)',
    color: 'var(--color-text-inverse)',
    border: '1px solid transparent'
  },
  forge: {
    background: 'rgba(var(--rgb-ot), 0.12)',
    color: 'var(--ot)',
    border: '1px solid rgba(var(--rgb-ot), 0.3)'
  },
  secondary: {
    background: 'rgba(var(--rgb-go), 0.1)',
    color: 'var(--go)',
    border: '1px solid rgba(var(--rgb-go), 0.25)'
  },
  ghost: {
    background: 'transparent',
    color: 'var(--tx2)',
    border: '1px solid var(--b1)'
  },
  danger: {
    background: 'rgba(var(--rgb-fail), 0.1)',
    color: 'var(--fail)',
    border: '1px solid rgba(var(--rgb-fail), 0.3)'
  }
};
const SIZES = {
  sm: {
    fontSize: '0.75rem',
    padding: '0.3rem 0.7rem',
    gap: '0.35rem'
  },
  md: {
    fontSize: '0.8125rem',
    padding: '0.5rem 1rem',
    gap: '0.5rem'
  },
  lg: {
    fontSize: '0.875rem',
    padding: '0.65rem 1.3rem',
    gap: '0.5rem'
  }
};
function Button({
  children,
  variant = 'primary',
  size = 'md',
  icon,
  mono = false,
  disabled = false,
  onClick,
  style,
  ...rest
}) {
  const v = VARIANTS[variant] || VARIANTS.primary;
  const s = SIZES[size] || SIZES.md;
  return /*#__PURE__*/React.createElement("button", _extends({
    type: "button",
    disabled: disabled,
    onClick: onClick,
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: s.gap,
      fontFamily: mono ? 'var(--font-mono)' : 'var(--font-body)',
      fontSize: s.fontSize,
      fontWeight: mono ? 700 : 500,
      letterSpacing: mono ? '0.06em' : '0',
      textTransform: mono ? 'uppercase' : 'none',
      padding: s.padding,
      borderRadius: 'var(--r-md)',
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.4 : 1,
      whiteSpace: 'nowrap',
      transition: 'filter var(--dur-mid) var(--ease-standard), opacity var(--dur-mid) var(--ease-standard)',
      ...v,
      ...style
    },
    onMouseEnter: e => {
      if (!disabled) e.currentTarget.style.filter = 'brightness(1.12)';
    },
    onMouseLeave: e => {
      e.currentTarget.style.filter = 'none';
    }
  }, rest), icon && /*#__PURE__*/React.createElement("span", {
    "aria-hidden": "true",
    style: {
      display: 'inline-flex',
      fontSize: '1.05em'
    }
  }, icon), children);
}
Object.assign(__ds_scope, { Button });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/Button.jsx", error: String((e && e.message) || e) }); }

// components/core/Card.jsx
try { (() => {
/**
 * Card + CardSection — the universal panel (CDEO §5 / P4).
 * Surface bg, 1px hairline border, r-md. Depth comes from surface steps, not
 * shadow. `elevated` lifts to --s2 with a panel shadow. `accent` paints a
 * product-coloured left rule (gold/purple/ok/warn/fail or any colour).
 */
const ACCENTS = {
  gold: 'var(--go)',
  purple: 'var(--ot)',
  ok: 'var(--gn)',
  warn: 'var(--am)',
  fail: 'var(--fail)',
  info: 'var(--cy)'
};
function Card({
  children,
  elevated = false,
  flush = false,
  accent,
  className,
  style
}) {
  const accentColor = accent ? ACCENTS[accent] || accent : null;
  return /*#__PURE__*/React.createElement("div", {
    className: className,
    style: {
      position: 'relative',
      background: elevated ? 'var(--s2)' : 'var(--s1)',
      border: flush ? 'none' : '1px solid var(--b1)',
      borderLeft: accentColor ? `3px solid ${accentColor}` : flush ? 'none' : '1px solid var(--b1)',
      borderRadius: flush ? 0 : 'var(--r-md)',
      padding: flush ? 0 : 'var(--sp-4)',
      color: 'var(--tx)',
      fontFamily: 'var(--font-body)',
      boxShadow: elevated ? 'var(--shadow-panel)' : 'none',
      ...style
    }
  }, children);
}
function CardSection({
  children,
  title,
  subtitle,
  action,
  style
}) {
  const showHeader = title || subtitle || action;
  return /*#__PURE__*/React.createElement("section", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: 'var(--sp-3)',
      ...style
    }
  }, showHeader && /*#__PURE__*/React.createElement("header", {
    style: {
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 'var(--sp-3)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0,
      flex: 1
    }
  }, title && /*#__PURE__*/React.createElement("h3", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: '0.6875rem',
      fontWeight: 700,
      letterSpacing: '0.2em',
      textTransform: 'uppercase',
      color: 'var(--tx2)'
    }
  }, title), subtitle && /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '4px 0 0',
      fontSize: '0.75rem',
      color: 'var(--tx3)',
      lineHeight: 1.5
    }
  }, subtitle)), action && /*#__PURE__*/React.createElement("div", {
    style: {
      flexShrink: 0
    }
  }, action)), /*#__PURE__*/React.createElement("div", null, children));
}
Object.assign(__ds_scope, { Card, CardSection });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/Card.jsx", error: String((e && e.message) || e) }); }

// components/core/DataRow.jsx
try { (() => {
/**
 * DataRow — canonical label / value line (CDEO §5 / P5).
 * Muted label left, value right. Mono for IDs/numbers/hashes. Semantic colour
 * on the value via `status`. Hairline divider underneath.
 */
const STATUS_COLOR = {
  ok: 'var(--gn)',
  warn: 'var(--am)',
  fail: 'var(--fail)',
  info: 'var(--cy)',
  gold: 'var(--go)',
  neutral: 'var(--tx2)'
};
function DataRow({
  label,
  value,
  mono = false,
  status,
  density = 'standard',
  divider = true,
  style
}) {
  const padY = density === 'compact' ? 'var(--sp-1)' : 'var(--sp-2)';
  const valueColor = status ? STATUS_COLOR[status] || 'var(--tx)' : 'var(--tx)';
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 'var(--sp-3)',
      paddingTop: padY,
      paddingBottom: padY,
      borderBottom: divider ? '1px solid var(--b1)' : 'none',
      fontFamily: 'var(--font-body)',
      ...style
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      color: 'var(--tx3)',
      fontSize: '0.75rem',
      fontWeight: 500,
      flexShrink: 0
    }
  }, label), /*#__PURE__*/React.createElement("span", {
    style: {
      color: valueColor,
      fontSize: '0.8125rem',
      fontFamily: mono ? 'var(--font-mono)' : 'var(--font-body)',
      fontVariantNumeric: mono ? 'tabular-nums' : 'normal',
      fontWeight: status ? 600 : 400,
      textAlign: 'right',
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap'
    }
  }, value));
}
Object.assign(__ds_scope, { DataRow });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/DataRow.jsx", error: String((e && e.message) || e) }); }

// components/core/EmptyState.jsx
try { (() => {
/**
 * EmptyState — every empty surface uses this (CDEO §5 / P7, invariant I-4).
 * Never a bare italic "No data yet". Title + hint, optional expectedAt /
 * blockedBy provenance, optional action. Honest about WHY it's empty.
 */
function EmptyState({
  glyph = '◌',
  title,
  hint,
  expectedAt,
  blockedBy,
  action,
  style
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      textAlign: 'center',
      gap: 'var(--sp-2)',
      padding: 'var(--sp-7) var(--sp-5)',
      border: '1px dashed var(--b2)',
      borderRadius: 'var(--r-md)',
      background: 'rgba(var(--rgb-s1), 0.4)',
      ...style
    }
  }, /*#__PURE__*/React.createElement("span", {
    "aria-hidden": "true",
    style: {
      fontSize: 26,
      color: 'var(--tx3)',
      lineHeight: 1
    }
  }, glyph), title && /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: '0.75rem',
      fontWeight: 700,
      letterSpacing: '0.12em',
      textTransform: 'uppercase',
      color: 'var(--tx2)'
    }
  }, title), hint && /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontSize: '0.75rem',
      color: 'var(--tx3)',
      maxWidth: 320,
      lineHeight: 1.6
    }
  }, hint), (expectedAt || blockedBy) && /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap: 'var(--sp-2)',
      marginTop: 'var(--sp-1)',
      flexWrap: 'wrap',
      justifyContent: 'center'
    }
  }, expectedAt && /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      color: 'var(--tx3)',
      border: '1px solid var(--b1)',
      borderRadius: 4,
      padding: '2px 6px'
    }
  }, "expected ", expectedAt), blockedBy && /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      color: 'var(--am)',
      border: '1px solid rgba(var(--rgb-am),0.25)',
      borderRadius: 4,
      padding: '2px 6px'
    }
  }, "blocked by ", blockedBy)), action && /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 'var(--sp-2)'
    }
  }, action));
}
Object.assign(__ds_scope, { EmptyState });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/EmptyState.jsx", error: String((e && e.message) || e) }); }

// components/core/StateChip.jsx
try { (() => {
/**
 * StateChip — explicit FSM state with a coloured dot (CDEO §5 / TASK-189).
 * Distinct from StatusChip: StateChip = machine state, StatusChip = outcome/health.
 */
const COLORS = {
  active: 'var(--gn)',
  idle: 'var(--tx3)',
  pending: 'var(--go)',
  locked: 'var(--opr-blue)',
  error: 'var(--fail)',
  complete: 'var(--gn)',
  running: 'var(--opr-blue)',
  paused: 'var(--go)',
  custom: 'var(--tx3)'
};
const RGB = {
  active: 'var(--rgb-gn)',
  idle: 'var(--rgb-neutral)',
  pending: 'var(--rgb-go)',
  locked: 'var(--rgb-opr-blue)',
  error: 'var(--rgb-fail)',
  complete: 'var(--rgb-gn)',
  running: 'var(--rgb-opr-blue)',
  paused: 'var(--rgb-go)',
  custom: 'var(--rgb-neutral)'
};
function StateChip({
  state = 'idle',
  label,
  color,
  size = 'md',
  animate,
  style
}) {
  const dot = state === 'custom' && color ? color : COLORS[state] || COLORS.idle;
  const rgb = RGB[state] || RGB.idle;
  const text = label || state.toUpperCase();
  const fontSize = size === 'sm' ? 7 : 9;
  const dotSize = size === 'sm' ? 5 : 6;
  const shouldAnimate = animate ?? state === 'running';
  return /*#__PURE__*/React.createElement("span", {
    role: "status",
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: 4,
      fontFamily: 'var(--font-mono)',
      fontSize,
      fontWeight: 700,
      letterSpacing: '0.06em',
      padding: size === 'sm' ? '1px 5px' : '2px 6px',
      borderRadius: 4,
      border: `1px solid rgba(${rgb}, 0.25)`,
      background: state === 'custom' && color ? 'transparent' : `rgba(${rgb}, 0.08)`,
      color: dot,
      whiteSpace: 'nowrap',
      ...style
    }
  }, /*#__PURE__*/React.createElement("span", {
    "aria-hidden": "true",
    style: {
      width: dotSize,
      height: dotSize,
      borderRadius: '50%',
      background: dot,
      flexShrink: 0,
      animation: shouldAnimate ? 'ds-pulse 1.4s ease-in-out infinite' : 'none'
    }
  }), text);
}
Object.assign(__ds_scope, { StateChip });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/StateChip.jsx", error: String((e && e.message) || e) }); }

// components/core/StatusChip.jsx
try { (() => {
/**
 * StatusChip — canonical semantic micro-pill (CDEO §5 / P6).
 * Outcome / health: ok · warn · fail · planned · neutral · pending.
 * Tiny mono uppercase; tinted bg + 1px ring. Never colour alone — always a label.
 */
const TOKENS = {
  ok: {
    bg: 'rgba(var(--rgb-gn), 0.15)',
    text: 'var(--gn)',
    ring: 'rgba(var(--rgb-gn), 0.30)'
  },
  warn: {
    bg: 'rgba(var(--rgb-am), 0.15)',
    text: 'var(--am)',
    ring: 'rgba(var(--rgb-am), 0.30)'
  },
  fail: {
    bg: 'rgba(var(--rgb-fail), 0.15)',
    text: 'var(--fail)',
    ring: 'rgba(var(--rgb-fail), 0.30)'
  },
  planned: {
    bg: 'rgba(var(--rgb-ot), 0.10)',
    text: 'var(--ot)',
    ring: 'rgba(var(--rgb-ot), 0.25)'
  },
  neutral: {
    bg: 'rgba(var(--rgb-neutral), 0.12)',
    text: 'var(--neutral)',
    ring: 'rgba(var(--rgb-neutral), 0.25)'
  },
  pending: {
    bg: 'rgba(var(--rgb-am), 0.08)',
    text: 'var(--go)',
    ring: 'rgba(var(--rgb-am), 0.20)'
  }
};
const STATUS_TO_VARIANT = {
  running: 'ok',
  active: 'ok',
  complete: 'ok',
  completed: 'ok',
  success: 'ok',
  live: 'ok',
  healthy: 'ok',
  approved: 'ok',
  online: 'ok',
  warning: 'warn',
  degraded: 'warn',
  elevated: 'warn',
  at_risk: 'warn',
  unstable: 'warn',
  failed: 'fail',
  error: 'fail',
  down: 'fail',
  critical: 'fail',
  rejected: 'fail',
  halted: 'fail',
  planned: 'planned',
  scheduled: 'planned',
  proposed: 'planned',
  queued: 'planned',
  draft: 'planned',
  not_started: 'neutral',
  idle: 'neutral',
  disabled: 'neutral',
  archived: 'neutral',
  paused: 'neutral',
  inactive: 'neutral',
  pending: 'pending',
  in_progress: 'pending',
  waiting: 'pending',
  processing: 'pending',
  building: 'pending'
};
function StatusChip({
  variant,
  status,
  label,
  size = 'compact',
  pulse,
  style
}) {
  const resolved = variant || (status ? STATUS_TO_VARIANT[String(status).toLowerCase().trim()] || 'neutral' : 'neutral');
  const t = TOKENS[resolved] || TOKENS.neutral;
  const text = label || (status ? String(status).replace(/_/g, ' ').toUpperCase() : resolved.toUpperCase());
  return /*#__PURE__*/React.createElement("span", {
    role: "status",
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      borderRadius: 4,
      padding: '1px 7px',
      minWidth: size === 'full' ? 72 : undefined,
      justifyContent: size === 'full' ? 'center' : undefined,
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      fontWeight: 700,
      letterSpacing: '0.07em',
      textTransform: 'uppercase',
      background: t.bg,
      color: t.text,
      border: `1px solid ${t.ring}`,
      whiteSpace: 'nowrap',
      flexShrink: 0,
      animation: pulse ? 'ds-pulse 1.5s ease-in-out infinite' : undefined,
      ...style
    }
  }, text);
}
Object.assign(__ds_scope, { StatusChip });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/StatusChip.jsx", error: String((e && e.message) || e) }); }

// components/data/MetricGauge.jsx
try { (() => {
/**
 * MetricGauge — the "—/100" master gauge (CDEO §5 / P8).
 * A 270° SVG arc. Used for VARA compliance, learning velocity, karma score.
 * Colour bands: ≥80 ok, ≥60 warn, else fail. Honest "—" when value is null.
 */
function arc(cx, cy, r, startDeg, endDeg) {
  const rad = d => d * Math.PI / 180;
  const sx = cx + r * Math.cos(rad(startDeg));
  const sy = cy + r * Math.sin(rad(startDeg));
  const ex = cx + r * Math.cos(rad(endDeg));
  const ey = cy + r * Math.sin(rad(endDeg));
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${sx} ${sy} A ${r} ${r} 0 ${large} 1 ${ex} ${ey}`;
}
function MetricGauge({
  value,
  max = 100,
  label,
  size = 120,
  accent,
  okAt = 80,
  warnAt = 60
}) {
  const has = value != null && !Number.isNaN(value);
  const pct = has ? Math.min(Math.max(value / max, 0), 1) : 0;
  const color = accent ? accent : !has ? 'var(--tx3)' : value >= okAt ? 'var(--gn)' : value >= warnAt ? 'var(--am)' : 'var(--fail)';
  const R = size * 0.36;
  const cx = size / 2;
  const cy = size / 2 + size * 0.04;
  const START = 135;
  const SWEEP = 270;
  const end = START + SWEEP * pct;
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 4
    }
  }, /*#__PURE__*/React.createElement("svg", {
    width: size,
    height: size * 0.8,
    viewBox: `0 0 ${size} ${size * 0.8}`
  }, /*#__PURE__*/React.createElement("path", {
    d: arc(cx, cy, R, START, START + SWEEP),
    fill: "none",
    stroke: "var(--b1)",
    strokeWidth: size * 0.06,
    strokeLinecap: "round"
  }), pct > 0.005 && /*#__PURE__*/React.createElement("path", {
    d: arc(cx, cy, R, START, end),
    fill: "none",
    stroke: color,
    strokeWidth: size * 0.06,
    strokeLinecap: "round"
  }), /*#__PURE__*/React.createElement("text", {
    x: cx,
    y: cy + size * 0.03,
    textAnchor: "middle",
    fontFamily: "var(--font-mono)",
    fontSize: size * 0.2,
    fontWeight: "700",
    fill: color
  }, has ? Math.round(value) : '—'), /*#__PURE__*/React.createElement("text", {
    x: cx,
    y: cy + size * 0.16,
    textAnchor: "middle",
    fontFamily: "var(--font-mono)",
    fontSize: size * 0.07,
    fill: "var(--tx3)"
  }, "/ ", max)), label && /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      fontWeight: 700,
      letterSpacing: '0.12em',
      textTransform: 'uppercase',
      color
    }
  }, label));
}
Object.assign(__ds_scope, { MetricGauge });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/data/MetricGauge.jsx", error: String((e && e.message) || e) }); }

// components/data/ProductCard.jsx
try { (() => {
/**
 * ProductCard — MANIFOLD ecosystem launchpad tile. Glyph + name + tagline +
 * status pill + description + Launch affordance. The hub's primary unit.
 * Composes StatusChip.
 */
function ProductCard({
  glyph = '◈',
  name = 'YUGA·SOL',
  tagline = 'Client Intelligence Layer',
  description = '',
  status = 'live',
  statusLabel,
  accent = 'gold',
  onLaunch
}) {
  const accentColor = accent === 'purple' ? 'var(--ot)' : accent === 'gold' ? 'var(--go)' : accent;
  const accentRgb = accent === 'purple' ? 'var(--rgb-ot)' : 'var(--rgb-go)';
  return /*#__PURE__*/React.createElement("div", {
    onClick: onLaunch,
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
      background: 'var(--s1)',
      border: '1px solid var(--b1)',
      borderRadius: 'var(--r-md)',
      padding: 'var(--sp-5)',
      cursor: 'pointer',
      transition: 'border-color var(--dur-mid) var(--ease-standard)'
    },
    onMouseEnter: e => {
      e.currentTarget.style.borderColor = `rgba(${accentRgb}, 0.4)`;
    },
    onMouseLeave: e => {
      e.currentTarget.style.borderColor = 'var(--b1)';
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 10
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 22,
      lineHeight: 1,
      color: accentColor
    }
  }, glyph), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 14,
      fontWeight: 700,
      letterSpacing: '0.05em',
      color: 'var(--tx)'
    }
  }, name), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      letterSpacing: '0.08em',
      color: 'var(--tx3)',
      marginTop: 2
    }
  }, tagline)), /*#__PURE__*/React.createElement(__ds_scope.StatusChip, {
    status: status,
    label: statusLabel
  })), description && /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontSize: 11,
      color: 'var(--tx2)',
      lineHeight: 1.6,
      flex: 1
    }
  }, description), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 10,
      fontWeight: 600,
      letterSpacing: '0.06em',
      color: accentColor,
      alignSelf: 'flex-start',
      padding: '6px 14px',
      borderRadius: 'var(--r-sm)',
      background: `rgba(${accentRgb}, 0.1)`,
      border: `1px solid rgba(${accentRgb}, 0.25)`
    }
  }, "Launch \u2192"));
}
Object.assign(__ds_scope, { ProductCard });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/data/ProductCard.jsx", error: String((e && e.message) || e) }); }

// components/data/SignalCard.jsx
try { (() => {
/**
 * SignalCard — KARMA signal tile (composite). A clickable workspace card:
 * asset header + direction badge, last close + delta, confidence bar, data
 * quality, SANGHA quorum, regime left-rule. Carries the mandatory simulation
 * disclaimer. Composes Badge; do not re-implement chips inside.
 */
const REGIME_BORDER = {
  Bullish: 'var(--gn)',
  Bearish: 'var(--fail)',
  Neutral: 'var(--neutral)',
  'Mild Bull': 'rgba(var(--rgb-gn),0.5)',
  'Mild Bear': 'rgba(var(--rgb-fail),0.5)',
  SPLIT: 'var(--am)'
};
const QUALITY = {
  HIGH: 'var(--gn)',
  MEDIUM: 'var(--am)',
  LOW: 'var(--fail)'
};
const SANGHA = {
  AGREE: {
    c: 'var(--gn)',
    rgb: 'var(--rgb-gn)'
  },
  SPLIT: {
    c: 'var(--am)',
    rgb: 'var(--rgb-am)'
  },
  CONFLICT: {
    c: 'var(--fail)',
    rgb: 'var(--rgb-fail)'
  }
};
function SignalCard({
  assetClass = 'Commodity',
  label = 'Gold Spot',
  instrumentId = 'XAU',
  direction = 'buy',
  confidence = 0.78,
  closePrice,
  changePct,
  regime = 'Bearish',
  quality = 'HIGH',
  sangha = 'AGREE',
  islamicEligible = true,
  selected = false,
  onClick
}) {
  const border = REGIME_BORDER[regime] || 'var(--neutral)';
  const dirColor = direction === 'buy' ? 'var(--gn)' : direction === 'sell' ? 'var(--fail)' : direction === 'hold' ? 'var(--am)' : 'var(--neutral)';
  const sg = SANGHA[sangha] || SANGHA.AGREE;
  const confPct = Math.abs(confidence * 100);
  return /*#__PURE__*/React.createElement("button", {
    onClick: onClick,
    style: {
      width: '100%',
      textAlign: 'left',
      background: selected ? 'var(--s2)' : 'var(--s1)',
      border: `1px solid ${selected ? 'rgba(var(--rgb-go),0.4)' : 'var(--b1)'}`,
      borderLeft: `4px solid ${border}`,
      borderRadius: 'var(--r-lg)',
      padding: 'var(--sp-4)',
      cursor: 'pointer',
      boxShadow: selected ? 'var(--shadow-gold)' : 'none',
      fontFamily: 'var(--font-body)',
      transition: 'border-color var(--dur-mid) var(--ease-standard), background var(--dur-mid) var(--ease-standard)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      marginBottom: 'var(--sp-2)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 11,
      fontWeight: 600,
      letterSpacing: '0.12em',
      textTransform: 'uppercase',
      color: 'var(--tx3)'
    }
  }, assetClass), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '2px 0 0',
      fontSize: 14,
      fontWeight: 700,
      color: 'var(--tx)'
    }
  }, label), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 11,
      color: 'var(--tx3)'
    }
  }, instrumentId)), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0
    }
  }, islamicEligible && /*#__PURE__*/React.createElement("span", {
    title: "AAOIFI SS21 eligible",
    style: {
      color: 'var(--gn)',
      fontSize: 13
    }
  }, "\u263D"), /*#__PURE__*/React.createElement(__ds_scope.Badge, {
    variant: direction
  }))), closePrice != null && /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 'var(--sp-2)',
      padding: '6px 10px',
      borderRadius: 'var(--r-md)',
      background: 'var(--s2)',
      border: '1px solid var(--b1)'
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      marginBottom: 2
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 8,
      letterSpacing: '0.12em',
      textTransform: 'uppercase',
      color: 'var(--tx3)'
    }
  }, "Last Close"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 8,
      fontWeight: 700,
      padding: '0 4px',
      borderRadius: 3,
      color: 'var(--gn)',
      background: 'rgba(var(--rgb-gn),0.12)',
      border: '1px solid rgba(var(--rgb-gn),0.3)'
    }
  }, "LIVE")), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 6
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 14,
      fontWeight: 700,
      color: 'var(--tx)'
    }
  }, closePrice.toLocaleString()), changePct != null && /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 11,
      fontWeight: 600,
      color: changePct >= 0 ? 'var(--gn)' : 'var(--fail)'
    }
  }, changePct >= 0 ? '▲ +' : '▼ ', changePct.toFixed(2), "%")))), /*#__PURE__*/React.createElement("div", {
    style: {
      marginBottom: 'var(--sp-3)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      justifyContent: 'space-between',
      marginBottom: 3
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 10,
      letterSpacing: '0.12em',
      textTransform: 'uppercase',
      color: 'var(--tx3)'
    }
  }, "Confidence"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 12,
      color: 'var(--tx2)'
    }
  }, (confidence * 100).toFixed(0), "%")), /*#__PURE__*/React.createElement("div", {
    style: {
      height: 6,
      background: 'var(--b1)',
      borderRadius: 'var(--r-full)',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      height: '100%',
      width: `${confPct}%`,
      background: dirColor,
      borderRadius: 'var(--r-full)'
    }
  }))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 6
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      width: 6,
      height: 6,
      borderRadius: '50%',
      background: QUALITY[quality]
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 8,
      fontWeight: 700,
      letterSpacing: '0.12em',
      color: QUALITY[quality]
    }
  }, quality)), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
      padding: '2px 6px',
      borderRadius: 4,
      color: sg.c,
      background: `rgba(${sg.rgb},0.1)`
    }
  }, "SANGHA ", sangha)), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 'var(--sp-2)',
      paddingTop: 6,
      borderTop: '1px solid rgba(var(--rgb-b1),0.5)'
    }
  }, /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 7,
      lineHeight: 1.6,
      color: 'var(--tx3)',
      opacity: 0.7
    }
  }, "AI-Generated \xB7 SIMULATION MODE \xB7 Not financial advice. Past performance does not guarantee future results.")));
}
Object.assign(__ds_scope, { SignalCard });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/data/SignalCard.jsx", error: String((e && e.message) || e) }); }

// ui_kits/manifold_forge/app.jsx
try { (() => {
/* MANIFOLD / Forge kit — app shell. Launchpad ⇄ Forge console. */
function ForgeApp() {
  const [view, setView] = React.useState('launchpad');
  if (view === 'forge') return /*#__PURE__*/React.createElement(window.ForgeConsole, {
    onBack: () => setView('launchpad')
  });
  return /*#__PURE__*/React.createElement(window.ForgeLaunchpad, {
    onLaunch: dest => setView(dest === 'forge' ? 'forge' : 'launchpad')
  });
}
ReactDOM.createRoot(document.getElementById('root')).render(/*#__PURE__*/React.createElement(ForgeApp, null));
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/manifold_forge/app.jsx", error: String((e && e.message) || e) }); }

// ui_kits/manifold_forge/forge_screens.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/* MANIFOLD / Forge kit — screens: ecosystem launchpad + Forge exec console.
 * Launchpad is flat (gold/purple on canvas); the Forge console wears the
 * forge-root surface (purple grid + scan-line). Composes bundle primitives. */
const MDS = window.MANIFOLDDesignSystem_39eb33;
const {
  useState: useFState
} = React;
const {
  ProductCard,
  Spine,
  MetricGauge,
  StatusChip,
  StateChip,
  Card,
  CardSection,
  DataRow,
  Button,
  EmptyState
} = MDS;
const PRODUCTS = [{
  glyph: '◈',
  name: 'YUGA·SOL',
  tagline: 'Client Intelligence Layer',
  accent: 'gold',
  status: 'live',
  description: 'Portfolio snapshot, live signals, VARA compliance score, HERMES brief — the client-facing financial AI.'
}, {
  glyph: '⬡',
  name: 'KOINON',
  tagline: 'Cooperative Intelligence',
  accent: 'purple',
  status: 'K-016 done',
  statusLabel: 'K-016 DONE',
  description: 'DVARA CommitGate · BATON protocol · VITARKA CH-COOP bridge — the co-operative agent layer.'
}, {
  glyph: '◉',
  name: 'CIC',
  tagline: 'Central Intelligence Core',
  accent: 'purple',
  status: 'scheduled',
  statusLabel: 'SG-3',
  description: 'EdgeXpert (India) node · OPR-002 · P-022 deferred to SG-3 — the distributed intelligence core.'
}];
const FLEET = [{
  id: 'COO',
  status: 'ok'
}, {
  id: 'CFO',
  status: 'ok'
}, {
  id: 'CTO',
  status: 'ok'
}, {
  id: 'CPO',
  status: 'ok'
}, {
  id: 'CDAO',
  status: 'warn',
  stale: '19h'
}, {
  id: 'CDEO',
  status: 'ok'
}, {
  id: 'CELO',
  status: 'ok'
}, {
  id: 'CKAO',
  status: 'ok'
}, {
  id: 'CINO',
  status: 'planned'
}];
function SectionLabel({
  children
}) {
  return /*#__PURE__*/React.createElement("p", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: '0.25em',
      color: 'rgba(var(--rgb-ot),0.8)',
      margin: '0 0 12px'
    }
  }, children);
}
function Stat({
  label,
  value,
  color
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      background: 'var(--s1)',
      border: '1px solid var(--b1)',
      borderRadius: 'var(--r-md)',
      padding: 16
    }
  }, /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '0 0 6px',
      fontFamily: 'var(--font-mono)',
      fontSize: 8,
      textTransform: 'uppercase',
      letterSpacing: '0.15em',
      color: 'var(--tx3)'
    }
  }, label), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 22,
      fontWeight: 700,
      color: color || 'var(--tx)'
    }
  }, value));
}

/* ── Launchpad ───────────────────────────────────────────────────── */
function Launchpad({
  onLaunch
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      overflow: 'hidden',
      background: 'var(--bg)'
    }
  }, /*#__PURE__*/React.createElement(Spine, {
    product: "MANIFOLD",
    dTag: "S-054",
    alerts: 2,
    operator: "APURV",
    onSwitch: () => onLaunch('yuga')
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      overflowY: 'auto',
      padding: '24px 32px',
      display: 'flex',
      flexDirection: 'column',
      gap: 28
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h1", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 20,
      fontWeight: 700,
      letterSpacing: '0.06em',
      color: 'var(--tx)'
    }
  }, "\u2B21 MANIFOLD"), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '4px 0 0',
      fontFamily: 'var(--font-mono)',
      fontSize: 11,
      color: 'var(--tx3)'
    }
  }, "Ecosystem Launchpad \xB7 Operator: APURV \xB7 the agentic OS")), /*#__PURE__*/React.createElement("section", null, /*#__PURE__*/React.createElement(SectionLabel, null, "Ecosystem Map \u2014 3 Products"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
      gap: 16
    }
  }, PRODUCTS.map(p => /*#__PURE__*/React.createElement(ProductCard, _extends({
    key: p.name
  }, p, {
    onLaunch: () => onLaunch(p.name === 'YUGA·SOL' ? 'yuga' : 'forge')
  }))))), /*#__PURE__*/React.createElement("section", null, /*#__PURE__*/React.createElement(SectionLabel, null, "Active Session"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))',
      gap: 12
    }
  }, /*#__PURE__*/React.createElement(Stat, {
    label: "Current Sprint",
    value: "S-054",
    color: "var(--ot)"
  }), /*#__PURE__*/React.createElement(Stat, {
    label: "Active Gates",
    value: "2",
    color: "var(--am)"
  }), /*#__PURE__*/React.createElement(Stat, {
    label: "Node \xB7 MBP",
    value: "\u25CF ONLINE",
    color: "var(--gn)"
  }), /*#__PURE__*/React.createElement(Stat, {
    label: "Node \xB7 EdgeXpert",
    value: "\u25CF SYNCING",
    color: "var(--am)"
  }))), /*#__PURE__*/React.createElement("section", null, /*#__PURE__*/React.createElement(SectionLabel, null, "Today's Highlights"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, 1fr)',
      gap: 12
    }
  }, [['1,890', 'Tests Passing', 'var(--gn)'], ['9', 'EXEC Agents', 'var(--ot)'], ['6', 'Signals Today', 'var(--go)']].map(([n, l, c]) => /*#__PURE__*/React.createElement("div", {
    key: l,
    style: {
      background: 'var(--s1)',
      border: '1px solid var(--b1)',
      borderRadius: 'var(--r-md)',
      padding: 20,
      textAlign: 'center'
    }
  }, /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 32,
      fontWeight: 700,
      color: c
    }
  }, n), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '6px 0 0',
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      textTransform: 'uppercase',
      letterSpacing: '0.12em',
      color: 'var(--tx3)'
    }
  }, l)))))));
}

/* ── Forge exec console (governance surface) ─────────────────────── */
const FORGE_TABS = [['◳', 'PULSE'], ['⬡', 'EXEC HUB'], ['⚙', 'AGENT OPS'], ['◈', 'GATES'], ['❏', 'CHRONICLE'], ['☰', 'BACKLOG']];
function ForgeConsole({
  onBack
}) {
  const [agent, setAgent] = useFState(null);
  const sel = FLEET.find(a => a.id === agent);
  return /*#__PURE__*/React.createElement("div", {
    className: "forge-root",
    style: {
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      overflow: 'hidden',
      position: 'relative'
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "forge-scanline"
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'relative',
      zIndex: 2,
      display: 'flex',
      flexDirection: 'column',
      height: '100%'
    }
  }, /*#__PURE__*/React.createElement(Spine, {
    product: "FORGE",
    dTag: "S-054",
    alerts: 2,
    operator: "APURV",
    onSwitch: onBack
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      display: 'flex',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement("nav", {
    style: {
      width: 92,
      flexShrink: 0,
      borderRight: '1px solid var(--forge-edge)',
      padding: '12px 8px',
      display: 'flex',
      flexDirection: 'column',
      gap: 4
    }
  }, FORGE_TABS.map(([ic, l], i) => /*#__PURE__*/React.createElement("div", {
    key: l,
    style: {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 4,
      padding: '8px 4px',
      borderRadius: 'var(--r-md)',
      cursor: 'pointer',
      color: i === 1 ? 'var(--ot)' : 'var(--tx3)',
      background: i === 1 ? 'rgba(var(--rgb-ot),0.1)' : 'transparent',
      border: `1px solid ${i === 1 ? 'rgba(var(--rgb-ot),0.25)' : 'transparent'}`
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 15
    }
  }, ic), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 7,
      fontWeight: 700,
      letterSpacing: '0.06em',
      textAlign: 'center'
    }
  }, l)))), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      overflowY: 'auto',
      padding: '20px 24px'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 18
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h1", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 15,
      fontWeight: 700,
      letterSpacing: '0.06em',
      color: 'var(--tx)'
    }
  }, "EXECUTIVE DASHBOARD"), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '2px 0 0',
      fontFamily: 'var(--font-mono)',
      fontSize: 10,
      color: 'var(--tx3)'
    }
  }, "Fleet of 9 EXEC agents \xB7 click a card to triage")), /*#__PURE__*/React.createElement(StateChip, {
    state: "running",
    label: "LIVE"
  })), /*#__PURE__*/React.createElement(SectionLabel, null, "Fleet"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))',
      gap: 10,
      marginBottom: 22
    }
  }, FLEET.map(a => {
    const on = agent === a.id;
    const dot = a.status === 'ok' ? 'var(--gn)' : a.status === 'warn' ? 'var(--am)' : 'var(--ot)';
    return /*#__PURE__*/React.createElement("button", {
      key: a.id,
      onClick: () => setAgent(a.id),
      style: {
        background: on ? 'rgba(var(--rgb-ot),0.08)' : 'var(--s1)',
        border: `1px solid ${on ? 'rgba(var(--rgb-ot),0.4)' : 'var(--b1)'}`,
        borderRadius: 'var(--r-md)',
        padding: '14px 10px',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8
      }
    }, /*#__PURE__*/React.createElement("span", {
      style: {
        width: 8,
        height: 8,
        borderRadius: '50%',
        background: dot,
        boxShadow: `0 0 8px ${dot}`
      }
    }), /*#__PURE__*/React.createElement("span", {
      style: {
        fontFamily: 'var(--font-mono)',
        fontSize: 11,
        fontWeight: 700,
        color: 'var(--tx)'
      }
    }, a.id), a.stale && /*#__PURE__*/React.createElement("span", {
      style: {
        fontFamily: 'var(--font-mono)',
        fontSize: 8,
        color: 'var(--am)'
      }
    }, "stale ", a.stale));
  })), /*#__PURE__*/React.createElement(SectionLabel, null, "Platform Learning Velocity"), /*#__PURE__*/React.createElement(Card, null, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 20
    }
  }, /*#__PURE__*/React.createElement(MetricGauge, {
    value: 74,
    label: "Velocity",
    size: 104,
    accent: "var(--ot)"
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }, /*#__PURE__*/React.createElement(DataRow, {
    label: "Weakest dimension",
    value: "abstention-calibration",
    mono: true
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "Next CDEO-L02 run",
    value: "Mon 00:00",
    mono: true
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "Friction surfaces < 80",
    value: "3",
    status: "warn",
    mono: true,
    divider: false
  }))))), sel && /*#__PURE__*/React.createElement("div", {
    style: {
      width: 300,
      flexShrink: 0,
      borderLeft: '1px solid var(--forge-edge)',
      background: 'rgba(15,15,26,0.85)',
      backdropFilter: 'blur(2px)',
      overflowY: 'auto',
      padding: 20,
      display: 'flex',
      flexDirection: 'column',
      gap: 16
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 14,
      fontWeight: 700,
      color: 'var(--tx)'
    }
  }, "AG-EXEC \xB7 ", sel.id), /*#__PURE__*/React.createElement(StatusChip, {
    status: sel.status === 'warn' ? 'degraded' : sel.status === 'ok' ? 'healthy' : 'planned'
  })), /*#__PURE__*/React.createElement(Card, {
    flush: true
  }, /*#__PURE__*/React.createElement(CardSection, {
    title: "Last 3 CLAF runs"
  }, /*#__PURE__*/React.createElement(DataRow, {
    label: "28 Apr",
    value: "\u2713 142s",
    status: "ok",
    mono: true,
    density: "compact"
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "27 Apr",
    value: "\u2713 138s",
    status: "ok",
    mono: true,
    density: "compact"
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "26 Apr",
    value: "\u2717 timeout",
    status: "fail",
    mono: true,
    density: "compact",
    divider: false
  }))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: 8
    }
  }, /*#__PURE__*/React.createElement(Button, {
    variant: "forge",
    mono: true,
    size: "sm",
    icon: "\u26A1"
  }, "Trigger CLAF now"), /*#__PURE__*/React.createElement(Button, {
    variant: "ghost",
    mono: true,
    size: "sm"
  }, "Investigate \u2192")), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 8,
      color: 'var(--tx3)',
      lineHeight: 1.6
    }
  }, "Side-rail keeps Dashboard context (CDEO J-4). A second click closes it."), /*#__PURE__*/React.createElement(Button, {
    variant: "ghost",
    size: "sm",
    onClick: () => setAgent(null)
  }, "Close rail")))));
}
Object.assign(window, {
  ForgeLaunchpad: Launchpad,
  ForgeConsole
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/manifold_forge/forge_screens.jsx", error: String((e && e.message) || e) }); }

// ui_kits/yuga_sol/Sidebar.jsx
try { (() => {
/* YUGA·SOL kit — left product navigation. Mirrors the real Sidebar:
 * gold "Y" mark, role switcher, Heroicon nav rows, alert badge on KARMA. */
const {
  useState
} = React;
const NAV = [{
  label: 'HOME',
  key: 'home',
  d: 'M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75'
}, {
  label: 'KARMA',
  key: 'karma',
  d: 'M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z'
}, {
  label: 'HERMES',
  key: 'hermes',
  d: 'M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z'
}, {
  label: 'PRAHARI',
  key: 'prahari',
  d: 'M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z'
}, {
  label: 'VELES',
  key: 'veles',
  d: 'M7.5 14.25v2.25m3-4.5v4.5m3-6.75v6.75m3-9v9M6 20.25h12A2.25 2.25 0 0020.25 18V6A2.25 2.25 0 0018 3.75H6A2.25 2.25 0 003.75 6v12A2.25 2.25 0 006 20.25z'
}, {
  label: 'SIGNALS',
  key: 'signals',
  d: 'M9.348 14.652a3.75 3.75 0 010-5.304m5.304 0a3.75 3.75 0 010 5.304m-7.425 2.121a6.75 6.75 0 010-9.546m9.546 0a6.75 6.75 0 010 9.546M12 12h.008v.008H12V12z'
}, {
  label: 'KOINON',
  key: 'koinon',
  d: 'M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0z'
}, {
  label: 'AUDIT TRAIL',
  key: 'audit',
  d: 'M3.75 9.776c.112-.017.227-.026.344-.026h15.812c.117 0 .232.009.344.026m-16.5 0a2.25 2.25 0 00-1.883 2.542l.857 6a2.25 2.25 0 002.227 1.932H19.05a2.25 2.25 0 002.227-1.932l.857-6a2.25 2.25 0 00-1.883-2.542m-16.5 0V6A2.25 2.25 0 016 3.75h3.879a1.5 1.5 0 011.06.44l2.122 2.12a1.5 1.5 0 001.06.44H18A2.25 2.25 0 0120.25 9v.776'
}];
function Icon({
  d
}) {
  return /*#__PURE__*/React.createElement("svg", {
    width: "16",
    height: "16",
    fill: "none",
    viewBox: "0 0 24 24",
    stroke: "currentColor",
    strokeWidth: "1.5",
    style: {
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement("path", {
    strokeLinecap: "round",
    strokeLinejoin: "round",
    d: d
  }));
}
function Sidebar({
  active,
  onNavigate,
  alerts = 3
}) {
  const [role, setRole] = useState('USE');
  return /*#__PURE__*/React.createElement("aside", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      width: 'var(--sidebar-w)',
      flexShrink: 0,
      background: 'var(--s1)',
      borderRight: '1px solid var(--b1)',
      height: '100%'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      padding: '16px 20px',
      borderBottom: '1px solid var(--b1)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 28,
      height: 28,
      borderRadius: 'var(--r-md)',
      background: 'rgba(var(--rgb-go),0.1)',
      border: '1px solid rgba(var(--rgb-go),0.2)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: 'var(--go)',
      fontWeight: 700,
      fontSize: 13
    }
  }, "Y"), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 14,
      fontWeight: 700,
      color: 'var(--go)',
      letterSpacing: '0.04em'
    }
  }, "YUGA\xB7SOL"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9,
      color: 'var(--tx3)',
      marginTop: 1
    }
  }, "Intelligence Platform"))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap: 4,
      padding: '8px 12px',
      borderBottom: '1px solid var(--b1)'
    }
  }, ['USE', 'BUILD', 'MAINTAIN'].map(r => /*#__PURE__*/React.createElement("button", {
    key: r,
    onClick: () => setRole(r),
    style: {
      flex: 1,
      fontFamily: 'var(--font-mono)',
      fontSize: 8,
      fontWeight: 700,
      letterSpacing: '0.08em',
      padding: '4px 0',
      borderRadius: 4,
      cursor: 'pointer',
      color: role === r ? 'var(--go)' : 'var(--tx3)',
      background: role === r ? 'rgba(var(--rgb-go),0.1)' : 'transparent',
      border: `1px solid ${role === r ? 'rgba(var(--rgb-go),0.25)' : 'var(--b1)'}`
    }
  }, r))), /*#__PURE__*/React.createElement("nav", {
    style: {
      flex: 1,
      padding: '14px 12px',
      display: 'flex',
      flexDirection: 'column',
      gap: 2,
      overflowY: 'auto'
    }
  }, NAV.map(item => {
    const on = active === item.key;
    return /*#__PURE__*/React.createElement("a", {
      key: item.key,
      onClick: () => onNavigate(item.key),
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '8px 12px',
        borderRadius: 'var(--r-md)',
        fontSize: 13,
        cursor: 'pointer',
        minWidth: 0,
        color: on ? 'var(--go)' : 'var(--tx2)',
        background: on ? 'rgba(var(--rgb-go),0.1)' : 'transparent',
        border: `1px solid ${on ? 'rgba(var(--rgb-go),0.2)' : 'transparent'}`
      }
    }, /*#__PURE__*/React.createElement(Icon, {
      d: item.d
    }), /*#__PURE__*/React.createElement("span", {
      style: {
        fontWeight: 500,
        flex: 1,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis'
      }
    }, item.label), item.key === 'karma' && alerts > 0 && /*#__PURE__*/React.createElement("span", {
      style: {
        background: 'var(--danger)',
        color: '#fff',
        borderRadius: 'var(--r-full)',
        fontFamily: 'var(--font-mono)',
        fontSize: 9,
        fontWeight: 700,
        padding: '1px 5px'
      }
    }, alerts));
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      padding: '12px 16px',
      borderTop: '1px solid var(--b1)',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center'
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      color: 'var(--tx3)'
    }
  }, "SIMULATION"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      color: 'var(--tx3)',
      border: '1px solid var(--b1)',
      borderRadius: 4,
      padding: '2px 5px'
    }
  }, "?")));
}
window.YugaSidebar = Sidebar;
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/yuga_sol/Sidebar.jsx", error: String((e && e.message) || e) }); }

// ui_kits/yuga_sol/app.jsx
try { (() => {
/* YUGA·SOL kit — app shell. Login → sidebar + routed screen. */
const {
  useState: useAppState
} = React;
function YugaApp() {
  const [loggedIn, setLoggedIn] = useAppState(false);
  const [route, setRoute] = useAppState('home');
  if (!loggedIn) return /*#__PURE__*/React.createElement(window.YugaLogin, {
    onEnter: () => setLoggedIn(true)
  });
  let screen;
  if (route === 'home') screen = /*#__PURE__*/React.createElement(window.YugaHome, {
    onGoto: setRoute
  });else if (route === 'karma') screen = /*#__PURE__*/React.createElement(window.YugaKarma, null);else screen = /*#__PURE__*/React.createElement(window.YugaPlaceholder, {
    label: route.toUpperCase()
  });
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      height: '100vh',
      background: 'var(--bg)',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement(window.YugaSidebar, {
    active: route,
    onNavigate: setRoute,
    alerts: 3
  }), /*#__PURE__*/React.createElement("main", {
    style: {
      flex: 1,
      minWidth: 0,
      height: '100%'
    }
  }, screen));
}
ReactDOM.createRoot(document.getElementById('root')).render(/*#__PURE__*/React.createElement(YugaApp, null));
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/yuga_sol/app.jsx", error: String((e && e.message) || e) }); }

// ui_kits/yuga_sol/screens.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/* YUGA·SOL kit — screens: Login, Home dashboard, KARMA signals workspace.
 * Composes the bundle primitives (SignalCard, MetricGauge, Card, DataRow,
 * StatusChip, Button, Badge). */
const DS = window.MANIFOLDDesignSystem_39eb33;
const {
  useState
} = React;
const {
  SignalCard,
  MetricGauge,
  Card,
  CardSection,
  DataRow,
  StatusChip,
  Button,
  Badge
} = DS;
const SIGNALS = [{
  id: 'XAU',
  assetClass: 'Commodity',
  label: 'Gold Spot',
  direction: 'buy',
  confidence: 0.78,
  closePrice: 2614.30,
  changePct: 0.42,
  regime: 'Bearish',
  quality: 'HIGH',
  sangha: 'AGREE',
  islamicEligible: true,
  features: [['momentum', '+0.34'], ['vol-z', '−0.12'], ['news-pol', '+0.21'], ['liq-buf', '0.08']],
  quorum: '5 / 6'
}, {
  id: 'BTC',
  assetClass: 'Crypto',
  label: 'Bitcoin',
  direction: 'hold',
  confidence: 0.41,
  closePrice: 67240,
  changePct: -1.83,
  regime: 'Bearish',
  quality: 'MEDIUM',
  sangha: 'SPLIT',
  islamicEligible: false,
  features: [['momentum', '−0.08'], ['vol-z', '+0.91'], ['news-pol', '−0.12'], ['liq-buf', '0.22']],
  quorum: '3 / 6'
}, {
  id: 'ETH',
  assetClass: 'Crypto',
  label: 'Ethereum',
  direction: 'hold',
  confidence: 0.38,
  closePrice: 3120.5,
  changePct: -0.94,
  regime: 'Neutral',
  quality: 'MEDIUM',
  sangha: 'AGREE',
  islamicEligible: false,
  features: [['momentum', '−0.03'], ['vol-z', '+0.44'], ['news-pol', '0.00'], ['liq-buf', '0.18']],
  quorum: '4 / 6'
}, {
  id: 'AAPL',
  assetClass: 'Equity',
  label: 'Apple Inc.',
  direction: 'buy',
  confidence: 0.66,
  closePrice: 229.87,
  changePct: 1.12,
  regime: 'Mild Bull',
  quality: 'HIGH',
  sangha: 'AGREE',
  islamicEligible: true,
  features: [['momentum', '+0.27'], ['vol-z', '−0.31'], ['news-pol', '+0.40'], ['liq-buf', '0.05']],
  quorum: '6 / 6'
}, {
  id: 'EURUSD',
  assetClass: 'FX',
  label: 'EUR / USD',
  direction: 'sell',
  confidence: 0.58,
  closePrice: 1.0842,
  changePct: -0.21,
  regime: 'Bearish',
  quality: 'MEDIUM',
  sangha: 'AGREE',
  islamicEligible: true,
  features: [['momentum', '−0.22'], ['vol-z', '+0.12'], ['news-pol', '−0.18'], ['liq-buf', '0.11']],
  quorum: '5 / 6'
}, {
  id: 'XAG',
  assetClass: 'Commodity',
  label: 'Silver Spot',
  direction: 'buy',
  confidence: 0.71,
  closePrice: 30.84,
  changePct: 0.88,
  regime: 'Mild Bull',
  quality: 'HIGH',
  sangha: 'AGREE',
  islamicEligible: true,
  features: [['momentum', '+0.31'], ['vol-z', '−0.05'], ['news-pol', '+0.14'], ['liq-buf', '0.09']],
  quorum: '5 / 6'
}];
function SectionLabel({
  children,
  accent = 'var(--ot)'
}) {
  return /*#__PURE__*/React.createElement("p", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: '0.2em',
      color: accent,
      margin: '0 0 12px'
    }
  }, children);
}
function TopBar({
  title,
  subtitle,
  action
}) {
  return /*#__PURE__*/React.createElement("header", {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '14px 28px',
      borderBottom: '1px solid var(--b1)',
      background: 'var(--s1)',
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h1", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 15,
      fontWeight: 700,
      letterSpacing: '0.06em',
      color: 'var(--tx)'
    }
  }, title), subtitle && /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '2px 0 0',
      fontFamily: 'var(--font-mono)',
      fontSize: 10,
      color: 'var(--tx3)'
    }
  }, subtitle)), action);
}

/* ── Login ───────────────────────────────────────────────────────── */
function LoginScreen({
  onEnter
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--bg)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 360,
      padding: 32,
      background: 'var(--s1)',
      border: '1px solid var(--b1)',
      borderRadius: 'var(--r-lg)',
      display: 'flex',
      flexDirection: 'column',
      gap: 18
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 12
    }
  }, /*#__PURE__*/React.createElement("img", {
    src: "../../assets/yuga-icon.svg",
    width: "40",
    height: "40",
    alt: "mark"
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 18,
      fontWeight: 700,
      color: 'var(--go)',
      letterSpacing: '0.04em'
    }
  }, "YUGA\xB7SOL"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      color: 'var(--tx3)',
      letterSpacing: '0.1em'
    }
  }, "CLIENT INTELLIGENCE LAYER"))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: 10
    }
  }, /*#__PURE__*/React.createElement("input", {
    defaultValue: "opr-001@manifold.os",
    style: inputStyle
  }), /*#__PURE__*/React.createElement("input", {
    type: "password",
    defaultValue: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022",
    style: inputStyle
  })), /*#__PURE__*/React.createElement(Button, {
    variant: "primary",
    onClick: onEnter,
    style: {
      width: '100%'
    }
  }, "Enter platform"), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 8,
      color: 'var(--tx3)',
      textAlign: 'center',
      lineHeight: 1.6
    }
  }, "SIMULATION MODE \xB7 UAE VARA targeted \xB7 Not financial advice")));
}
const inputStyle = {
  background: 'var(--bg)',
  border: '1px solid var(--b1)',
  borderRadius: 'var(--r-md)',
  padding: '10px 12px',
  fontFamily: 'var(--font-mono)',
  fontSize: 12,
  color: 'var(--tx)',
  outline: 'none'
};

/* ── Home dashboard ──────────────────────────────────────────────── */
function HomeScreen({
  onGoto
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement(TopBar, {
    title: "YUGA\xB7SOL",
    subtitle: "Client Intelligence Layer",
    action: /*#__PURE__*/React.createElement("span", {
      style: {
        fontFamily: 'var(--font-mono)',
        fontSize: 9,
        fontWeight: 700,
        padding: '4px 12px',
        borderRadius: 'var(--r-full)',
        background: 'rgba(var(--rgb-gn),0.12)',
        color: 'var(--gn)',
        border: '1px solid rgba(var(--rgb-gn),0.3)'
      }
    }, "\u25CF PLATFORM LIVE")
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      overflowY: 'auto',
      padding: '24px 28px',
      display: 'flex',
      flexDirection: 'column',
      gap: 22
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      padding: '22px 26px',
      borderRadius: 'var(--r-lg)',
      border: '1px solid rgba(var(--rgb-go),0.2)',
      background: 'linear-gradient(135deg, rgba(var(--rgb-go),0.08), rgba(var(--rgb-ot),0.04))'
    }
  }, /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 22,
      fontWeight: 700,
      color: 'var(--tx)',
      letterSpacing: '0.03em'
    }
  }, "Welcome back, OPR-001"), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '4px 0 0',
      fontFamily: 'var(--font-mono)',
      fontSize: 11,
      color: 'var(--tx3)'
    }
  }, "Friday, 13 June 2026 \xB7 3 things need you")), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: '1fr 1fr',
      gap: 16
    }
  }, /*#__PURE__*/React.createElement(Card, {
    accent: "ok"
  }, /*#__PURE__*/React.createElement(CardSection, {
    title: "Portfolio Snapshot"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      marginBottom: 6
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 28,
      fontWeight: 700,
      color: 'var(--tx)'
    }
  }, "$1,284,000"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      color: 'var(--tx3)'
    }
  }, "NAV")), /*#__PURE__*/React.createElement(DataRow, {
    label: "Today's P&L",
    value: "\u2212$4,210 (\u22120.33%)",
    status: "fail",
    mono: true
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "Open positions",
    value: "14",
    mono: true
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "Currency",
    value: "USD",
    mono: true,
    divider: false
  }))), /*#__PURE__*/React.createElement(Card, {
    accent: "gold"
  }, /*#__PURE__*/React.createElement(CardSection, {
    title: "Today's Signals"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      justifyContent: 'space-around',
      marginBottom: 10
    }
  }, [['3', 'BUY', 'var(--gn)'], ['1', 'SELL', 'var(--fail)'], ['2', 'HOLD', 'var(--am)']].map(([n, l, c]) => /*#__PURE__*/React.createElement("div", {
    key: l,
    style: {
      textAlign: 'center'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 24,
      fontWeight: 700,
      color: c
    }
  }, n), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 8,
      letterSpacing: '0.12em',
      color: c,
      marginTop: 4
    }
  }, l)))), /*#__PURE__*/React.createElement(DataRow, {
    label: "Last signal",
    value: "06:14 GST",
    mono: true
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "Total today",
    value: "6",
    mono: true,
    divider: false
  }))), /*#__PURE__*/React.createElement(Card, {
    accent: "purple"
  }, /*#__PURE__*/React.createElement(CardSection, {
    title: "Platform Health \xB7 VARA"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 18
    }
  }, /*#__PURE__*/React.createElement(MetricGauge, {
    value: 87,
    label: "Compliant",
    size: 104
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }, /*#__PURE__*/React.createElement(DataRow, {
    label: "VARA checks",
    value: "22 / 24",
    mono: true
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "ALECTO chain",
    value: "INTACT",
    status: "ok",
    mono: true
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "Chain length",
    value: "1,284",
    mono: true,
    divider: false
  }))))), /*#__PURE__*/React.createElement(Card, {
    accent: "warn"
  }, /*#__PURE__*/React.createElement(CardSection, {
    title: "HERMES Brief",
    action: /*#__PURE__*/React.createElement(Button, {
      size: "sm",
      variant: "secondary",
      onClick: () => onGoto('hermes')
    }, "Full brief \u2192")
  }, /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontSize: 12,
      color: 'var(--tx2)',
      lineHeight: 1.7
    }
  }, "Overnight: XAU regime held BEAR at 78%; SANGHA quorum agreed BUY on gold and silver. One CDAO agent stale 19h \u2014 triage queued. No audit anomalies."), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: '10px 0 0',
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      color: 'var(--tx3)'
    }
  }, "Generated 06:02 GST")))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement(SectionLabel, null, "Quick Navigation"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(6, 1fr)',
      gap: 10
    }
  }, [['◈', 'KARMA', 'karma'], ['☀', 'HERMES', 'hermes'], ['⚡', 'VELES', 'veles'], ['⊞', 'PRAHARI', 'prahari'], ['◉', 'SIGNALS', 'signals'], ['✓', 'AUDIT', 'audit']].map(([ic, l, k]) => /*#__PURE__*/React.createElement("button", {
    key: l,
    onClick: () => onGoto(k),
    style: {
      background: 'var(--s1)',
      border: '1px solid var(--b1)',
      borderRadius: 'var(--r-md)',
      padding: '14px 10px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 8,
      cursor: 'pointer',
      fontFamily: 'var(--font-mono)',
      fontSize: 10,
      fontWeight: 600,
      color: 'var(--tx)',
      letterSpacing: '0.06em'
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 18,
      color: 'var(--go)'
    }
  }, ic), l))))));
}

/* ── KARMA signals + workspace drawer ────────────────────────────── */
function KarmaScreen() {
  const [sel, setSel] = useState('XAU');
  const [decision, setDecision] = useState({});
  const active = SIGNALS.find(s => s.id === sel);
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement(TopBar, {
    title: "KARMA",
    subtitle: "Signal workspace \xB7 regime BEAR \u2198 78%",
    action: /*#__PURE__*/React.createElement(DS.StateChip, {
      state: "custom",
      label: "REGIME BEAR",
      color: "var(--fail)"
    })
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      display: 'flex',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      overflowY: 'auto',
      padding: '20px 24px'
    }
  }, /*#__PURE__*/React.createElement(SectionLabel, {
    accent: "var(--go)"
  }, "Live Signals \xB7 6 instruments"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
      gap: 14
    }
  }, SIGNALS.map(s => /*#__PURE__*/React.createElement(SignalCard, _extends({
    key: s.id
  }, s, {
    instrumentId: s.id,
    selected: sel === s.id,
    onClick: () => setSel(s.id)
  }))))), active && /*#__PURE__*/React.createElement("div", {
    style: {
      width: 320,
      flexShrink: 0,
      borderLeft: '1px solid var(--b1)',
      background: 'var(--s1)',
      overflowY: 'auto',
      padding: 20,
      display: 'flex',
      flexDirection: 'column',
      gap: 16
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between'
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 15,
      fontWeight: 700,
      color: 'var(--tx)'
    }
  }, active.id), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 11,
      color: 'var(--tx3)'
    }
  }, active.label)), /*#__PURE__*/React.createElement(Badge, {
    variant: active.direction
  })), /*#__PURE__*/React.createElement(Card, {
    flush: true
  }, /*#__PURE__*/React.createElement(CardSection, {
    title: "Features"
  }, active.features.map(([k, v]) => /*#__PURE__*/React.createElement(DataRow, {
    key: k,
    label: k,
    value: v,
    mono: true,
    density: "compact"
  })))), /*#__PURE__*/React.createElement(Card, {
    flush: true
  }, /*#__PURE__*/React.createElement(CardSection, {
    title: "Provenance"
  }, /*#__PURE__*/React.createElement(DataRow, {
    label: "SANGHA quorum",
    value: active.quorum,
    status: "ok",
    mono: true,
    density: "compact"
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "BODHI regime",
    value: active.regime,
    mono: true,
    density: "compact"
  }), /*#__PURE__*/React.createElement(DataRow, {
    label: "Groupthink check",
    value: "PASSED",
    status: "ok",
    mono: true,
    density: "compact",
    divider: false
  }))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement(SectionLabel, {
    accent: "var(--go)"
  }, "Decision"), decision[active.id] ? /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      padding: 10,
      borderRadius: 'var(--r-md)',
      background: 'rgba(var(--rgb-gn),0.08)',
      border: '1px solid rgba(var(--rgb-gn),0.25)'
    }
  }, /*#__PURE__*/React.createElement(StatusChip, {
    variant: "ok",
    label: decision[active.id]
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: 'var(--font-mono)',
      fontSize: 9,
      color: 'var(--tx3)'
    }
  }, "logged \u2192 audit SANGHA-", active.id, "-2614")) : /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap: 8
    }
  }, /*#__PURE__*/React.createElement(Button, {
    variant: "primary",
    size: "sm",
    style: {
      flex: 1
    },
    onClick: () => setDecision(d => ({
      ...d,
      [active.id]: 'PLACED'
    }))
  }, "Place"), /*#__PURE__*/React.createElement(Button, {
    variant: "ghost",
    size: "sm",
    style: {
      flex: 1
    },
    onClick: () => setDecision(d => ({
      ...d,
      [active.id]: 'SKIPPED'
    }))
  }, "Skip"))), /*#__PURE__*/React.createElement("p", {
    style: {
      margin: 0,
      fontFamily: 'var(--font-mono)',
      fontSize: 7,
      color: 'var(--tx3)',
      lineHeight: 1.6,
      opacity: 0.7
    }
  }, "AI-Generated \xB7 SIMULATION MODE \xB7 Not financial advice."))));
}

/* ── Generic placeholder for un-built routes ─────────────────────── */
function PlaceholderScreen({
  label
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      flexDirection: 'column',
      height: '100%'
    }
  }, /*#__PURE__*/React.createElement(TopBar, {
    title: label,
    subtitle: "Surface"
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 32
    }
  }, /*#__PURE__*/React.createElement(DS.EmptyState, {
    title: `${label} not in this kit`,
    hint: "This UI kit demonstrates HOME and KARMA end-to-end. Other surfaces are referenced for navigation only."
  })));
}
Object.assign(window, {
  YugaLogin: LoginScreen,
  YugaHome: HomeScreen,
  YugaKarma: KarmaScreen,
  YugaPlaceholder: PlaceholderScreen
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/yuga_sol/screens.jsx", error: String((e && e.message) || e) }); }

__ds_ns.Spine = __ds_scope.Spine;

__ds_ns.Badge = __ds_scope.Badge;

__ds_ns.Button = __ds_scope.Button;

__ds_ns.Card = __ds_scope.Card;

__ds_ns.CardSection = __ds_scope.CardSection;

__ds_ns.DataRow = __ds_scope.DataRow;

__ds_ns.EmptyState = __ds_scope.EmptyState;

__ds_ns.StateChip = __ds_scope.StateChip;

__ds_ns.StatusChip = __ds_scope.StatusChip;

__ds_ns.MetricGauge = __ds_scope.MetricGauge;

__ds_ns.ProductCard = __ds_scope.ProductCard;

__ds_ns.SignalCard = __ds_scope.SignalCard;

})();
