import { Switch } from "@ark-ui/react";
import addSymbol from "@iconify-icons/material-symbols/add-outline-rounded";
import arrowOutwardSymbol from "@iconify-icons/material-symbols/arrow-outward-outline-rounded";
import chevronRightSymbol from "@iconify-icons/material-symbols/chevron-right-outline-rounded";
import { css, cva, cx } from "@pochical/styled-system/css";
import { ArrowUpRight, ChevronRight, Plus } from "lucide-react";
import { createContext, useContext, useId } from "react";
import type { ReactNode } from "react";

import { useDevice } from "../lib/design-device";
import { MaterialSymbol } from "./design-symbol";
import type { SymbolData } from "./design-symbol";
import { SegmentedContext, srOnly } from "./design-ui";

// Lists and their rows, a row's toggle, and the row that sums up days.

// A number of days that opens what they are: 今月のお休み under the
// calendar, みんな休み under the group's shifts. A rounded row, not a pill:
// it opens what it sums up, where the pills below it do something.
// Colored as the hub's 次のみんな休み: the label quiet,
// the number in the color of days off, and the chevron faint, as the
// platforms' rows that open more: the whole row is what is pressed.
export const summaryRow = {
  chevron: css({
    alignSelf: "center",
    color: "text.quaternary",
    marginLeft: "12px",
  }),
  count: css({
    alignItems: "baseline",
    color: "accent.default",
    display: "flex",
    fontSize: "25px",
  }),
  row: css({
    alignItems: "center",
    bg: "fill.quaternary",
    border: 0,
    borderRadius: "2xl",
    color: "text.secondary",
    cursor: "pointer",
    display: "flex",
    flexShrink: 0,
    justifyContent: "space-between",
    padding: "12px 16px",
    textStyle: "footnote",
    width: "100%",
  }),
  unit: css({ marginLeft: "2px", textStyle: "footnote" }),
};

// The label and the number may be names that roll, as the calendar's
// do with the month.
export function SummaryRow({
  label,
  days,
  onOpen,
  unit = "日",
}: {
  label: ReactNode;
  days: ReactNode;
  onOpen: () => void;
  unit?: string;
}) {
  return (
    <button
      aria-haspopup="dialog"
      className={summaryRow.row}
      onClick={onOpen}
      type="button"
    >
      <span>{label}</span>
      <strong className={summaryRow.count}>
        {days}
        <span className={summaryRow.unit}>{unit}</span>
        <ChevronRight
          aria-hidden="true"
          className={summaryRow.chevron}
          size={17}
        />
      </strong>
    </button>
  );
}

// A list of rows on one rounded ground, as a grouped list on iOS and a
// card of list items on Android.
export const listStyle = css({
  bg: "fill.quaternary",
  borderRadius: "2xl",
  overflow: "hidden",
});

// Android's settings lists (SegmentedContext): each row a segment of its
// own on the rows' fill, as the app's SegmentedListItem, ListItemDefaults'
// segmentedShapes and SegmentedGap draw them: 2dp apart, the inner
// corners extra small and the group's outer ones large, a pressed row
// rounding out to large all round. The rows draw no lines between them.
// A group of choices' hidden name (a ChoiceList's) and a ListDivider's
// words are not segments: they sit between them on the page.
const segmentedListStyle = css({
  "& > :not([data-part=label], [role=separator])": {
    _active: { "&:is(button, label)": { borderRadius: "lg" } },
    bg: "fill.quaternary",
    borderRadius: "xs",
    overflow: "hidden",
    transition: "border-radius 0.15s",
  },
  "& > :nth-child(1 of :not([data-part=label], [role=separator]))": {
    borderTopLeftRadius: "lg",
    borderTopRightRadius: "lg",
  },
  "& > :nth-last-child(1 of :not([data-part=label], [role=separator]))": {
    borderBottomLeftRadius: "lg",
    borderBottomRightRadius: "lg",
  },
  display: "flex",
  flexDirection: "column",
  gap: "2px",
});

// What a list of rows is drawn as here, the one place it is decided for
// every list (List, ChoiceList, SortableList): its ground, and the mark
// its rows read to draw no lines between them in a segmented one.
export function useListLook(className?: string) {
  const segmented = useContext(SegmentedContext);
  return {
    className: cx(segmented ? segmentedListStyle : listStyle, className),
    "data-segmented": segmented ? "" : undefined,
  };
}

export function List({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div {...useListLook(className)}>{children}</div>;
}

// A quiet line inside a list, where its rows go on as something else, as
// where the patterns' buttons go on to their next page. Not a row, so the
// row after it draws no line of its own.
// Its line is a row's separator, as iOS draws the page's first row with
// its caption inside: inset as the rows' lines are, from where the words
// start after a mark.
const listDividerStyle = css({
  "&::before": {
    borderTop: "1px solid token(colors.separator)",
    content: '""',
    left: "16px",
    position: "absolute",
    right: "16px",
    top: 0,
  },
  "[data-list-row]:has(> [data-part=leading]) + &": {
    "&::before": { left: "56px" },
  },
  "[data-segmented] > &": { "&::before": { display: "none" } },
  color: "text.tertiary",
  padding: "12px 16px 4px",
  position: "relative",
  textStyle: "caption",
});

export function ListDivider({ children }: { children: ReactNode }) {
  return (
    <div className={listDividerStyle} role="separator">
      {children}
    </div>
  );
}

const listRowRoot = cva({
  base: {
    // A line between rows, not above the first: only a row that follows
    // another, whatever else the list holds, like a legend. As iOS draws
    // it: from where the words start to 16px short of the right edge. A
    // segmented list's rows are apart already.
    ":not([data-segmented]) > [data-list-row] + &": {
      "&::before": {
        borderTop: "1px solid token(colors.separator)",
        content: '""',
        left: "16px",
        position: "absolute",
        right: "16px",
        top: 0,
      },
      "&:has(> [data-part=leading])::before": { left: "56px" },
    },
    alignItems: "center",
    bg: "transparent",
    border: 0,
    color: "text.primary",
    display: "flex",
    textStyle: "body",
    gap: "12px",
    // iOS 26's list rows: 52pt, and about 67pt with a subtitle.
    minHeight: "52px",
    paddingInline: "16px",
    // Every row, the first too: its separator hangs from it, and so does
    // a switch's hidden checkbox. Left to a box outside the scrolling
    // list, the checkbox stays where the row was before the list scrolled,
    // and iOS Safari scrolls the whole page to it when a tap focuses it.
    position: "relative",
    textAlign: "left",
    width: "100%",
  },
  // A segment of Android's settings list, as Material's list items: 56dp
  // (72dp with a line under), its symbol 16dp before the words, which
  // are bodyLarge.
  compoundVariants: [
    { css: { minHeight: "72px" }, segmented: true, twoLine: true },
  ],
  defaultVariants: { segmented: false, twoLine: false },
  variants: {
    segmented: {
      false: {},
      true: { gap: "16px", minHeight: "56px", textStyle: "callout" },
    },
    // Room over and under the words, which a subtitle that runs to a
    // second line would otherwise fill to the row's edges.
    twoLine: { false: {}, true: { minHeight: "68px", paddingBlock: "12px" } },
  },
});

// A row's frame where it is drawn: a segment's in Android's settings
// list, iOS's row everywhere else. Rows drawn by hand take it too.
export function useRowClass(twoLine = false) {
  const segmented = useContext(SegmentedContext);
  return listRowRoot({ segmented, twoLine });
}

// A row's value and its › or ↗: quiet on iOS; in Android's settings, as
// all a list item's trailing content, in onSurfaceVariant.
const rowValue = cva({
  base: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textAlign: "right",
    textOverflow: "ellipsis",
    textStyle: "subheadline",
    whiteSpace: "nowrap",
  },
  variants: {
    segmented: {
      false: { color: "text.tertiary" },
      true: { color: "text.secondary" },
    },
  },
});
const rowArrow = cva({
  base: { flexShrink: 0, marginRight: "-4px" },
  variants: {
    segmented: {
      false: { color: "text.quaternary" },
      true: { color: "text.secondary" },
    },
  },
});

// The symbol leading a row of Android's settings, in the accent
// (Material's primary), or in danger's color with the row's words.
const rowSymbol = css({ color: "accent.fill" });

// What leads a row: what it brings (a face, a mark), else its symbol
// where the platform leads every row with one.
function useLead(
  leading: ReactNode,
  symbol: SymbolData | undefined,
  danger = false
): ReactNode {
  const segmented = useContext(SegmentedContext);
  if (leading !== undefined && leading !== null && leading !== false) {
    return leading;
  }
  if (!segmented || symbol === undefined) {
    return null;
  }
  return (
    <MaterialSymbol className={danger ? undefined : rowSymbol} icon={symbol} />
  );
}

// One row of a list, and its parts for rows drawn by hand.
export const listRow = {
  arrow: rowArrow({ segmented: false }),
  // A row that adds one more to its list: its plus and words in the
  // accent, a page's chevron gray as on any row.
  adds: css({ "& > span": { color: "accent.default" } }),
  label: css({
    "& small": { color: "text.tertiary", textStyle: "caption" },
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
    gap: "2px",
  }),
  // With nothing on the right but a control, the label takes the room.
  labelGrow: css({ flex: 1, minWidth: 0 }),
  // A name someone typed, on one line: cut short with … so the value and
  // arrow after it stay whole (spec/text-limits.md).
  labelText: css({
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  }),
  valueWhole: css({ flex: "none" }),
  // One width whatever it holds, so every row's words start at the same
  // place, 56px in, as under iOS's icons.
  leading: css({
    // What it holds keeps its own size rather than squeezing to fit.
    "& > *": { flexShrink: 0 },
    color: "text.secondary",
    display: "flex",
    flexShrink: 0,
    justifyContent: "center",
    width: "28px",
  }),
  root: listRowRoot(),
  // A row of two lines, like a chat's name over its last message: taller,
  // as the platforms' two-line list rows are.
  twoLine: listRowRoot({ twoLine: true }),
  // Rows that do something when pressed.
  pressable: css({
    _hover: { "&:is(button)": { bg: "fill.tertiary" } },
    cursor: "pointer",
  }),
  // One that cannot be changed now, dimmed as the system dims a disabled
  // row, its card left as it is.
  disabled: css({ "& > *": { opacity: 0.5 } }),
  danger: css({
    "& > *": { color: "danger.default" },
    color: "danger.default",
  }),
  value: rowValue({ segmented: false }),
};

// How a row ends: the › of a row that goes on to a page, or the ↗ of one
// that leaves the app (the site's pages, the store), in each platform's
// symbols.
function RowEnd({
  outside,
  segmented,
}: {
  outside: boolean;
  segmented: boolean;
}) {
  if (segmented) {
    return (
      <MaterialSymbol
        className={rowArrow({ segmented })}
        icon={outside ? arrowOutwardSymbol : chevronRightSymbol}
        size={outside ? 20 : 24}
      />
    );
  }
  const Arrow = outside ? ArrowUpRight : ChevronRight;
  return <Arrow aria-hidden="true" className={listRow.arrow} size={17} />;
}

// A control that says its value, as a pull-down, is named by the row's
// label and then the value, as the platforms read a Picker's row: シフト
// 日勤. The row's own <label> would name it シフト alone.
export const RowLabelContext = createContext<string | undefined>(undefined);

// A row: its label, a value on the right, something before the label
// (an icon, a mark, a face), and a control after it (a switch, a field).
// Pressed, it is a button with an arrow; holding a control, or pointing at
// one with htmlFor, it is that control's label. `danger` is for rows that
// remove something, and `truncate` for a label that is a typed name.
// `detail` is a line under the label, and makes it a two-line row.
// `symbol` leads it in Android's settings lists, where every row has one
// (spec/calendar.md), unless `leading` brings a face or a mark instead;
// iOS's lists go without.
export function ListRow({
  label,
  value,
  leading,
  symbol,
  control,
  onClick,
  arrow,
  leaves = false,
  danger = false,
  truncate = false,
  detail,
  htmlFor,
  disabled,
  className,
  labelClassName,
  valueClassName,
  ...rest
}: {
  label: ReactNode;
  value?: ReactNode;
  leading?: ReactNode;
  symbol?: SymbolData;
  control?: ReactNode;
  onClick?: () => void;
  // Shown on pressable rows unless false; a node replaces the chevron.
  arrow?: ReactNode;
  // A row that leaves the app ends in ↗ instead of the chevron.
  leaves?: boolean;
  danger?: boolean;
  truncate?: boolean;
  detail?: ReactNode;
  htmlFor?: string;
  disabled?: boolean;
  className?: string;
  labelClassName?: string;
  valueClassName?: string;
  "aria-label"?: string;
  "aria-pressed"?: boolean;
  "aria-expanded"?: boolean;
}) {
  const pressable = Boolean(onClick);
  const isLabel = !pressable && (control !== undefined || Boolean(htmlFor));
  const id = useId();
  // The label's id, for a control it names.
  const labelId = isLabel ? id : undefined;
  const segmented = useContext(SegmentedContext);
  const frame = useRowClass(detail !== undefined);
  const lead = useLead(leading, symbol, danger);
  const shownArrow =
    arrow === undefined || arrow === true
      ? pressable && <RowEnd outside={leaves} segmented={segmented} />
      : arrow || null;
  const content = (
    <>
      {lead && (
        <span className={listRow.leading} data-part="leading">
          {lead}
        </span>
      )}
      <span
        className={cx(
          listRow.label,
          (value === undefined || truncate) && listRow.labelGrow,
          labelClassName
        )}
        id={labelId}
      >
        {truncate ? <span className={listRow.labelText}>{label}</span> : label}
        {detail !== undefined && <small>{detail}</small>}
      </span>
      {value !== undefined && (
        <span
          className={cx(
            rowValue({ segmented }),
            truncate && listRow.valueWhole,
            valueClassName
          )}
        >
          {value}
        </span>
      )}
      <RowLabelContext.Provider value={labelId}>
        {control}
      </RowLabelContext.Provider>
      {shownArrow}
    </>
  );
  const rowClass = cx(
    frame,
    disabled === true
      ? listRow.disabled
      : (pressable || isLabel) && listRow.pressable,
    danger && listRow.danger,
    className
  );
  if (pressable) {
    return (
      <button
        className={rowClass}
        data-list-row=""
        disabled={disabled}
        onClick={onClick}
        type="button"
        {...rest}
      >
        {content}
      </button>
    );
  }
  if (isLabel) {
    return (
      <label className={rowClass} data-list-row="" htmlFor={htmlFor} {...rest}>
        {content}
      </label>
    );
  }
  return (
    <div className={rowClass} data-list-row="" {...rest}>
      {content}
    </div>
  );
}

const swatchStyle = css({
  borderRadius: "circle",
  flexShrink: 0,
  height: "10px",
  width: "10px",
});

// An on and off switch, as the platforms' Toggle and Switch: a track that
// fills with the theme when on, and a knob that slides across. Ark UI's
// Switch does the rest: the hidden checkbox, its label and focus.
// iOS's is a 44×26 track whose white knob slides across. Android's is
// Material 3's: a 52×32 track, outlined while off, whose thumb is small
// and in the outline's color while off, grows as it slides on, in the
// color on the accent, and grows again while pressed, all about its
// center.
const toggle = {
  thumb: cva({
    base: { borderRadius: "circle", display: "block" },
    variants: {
      platform: {
        android: {
          "--center": "14px",
          "--size": "16px",
          _active: { "--size": "28px" },
          _checked: {
            "--center": "34px",
            "--size": "24px",
            _active: { "--size": "28px" },
            bg: "accent.onFill",
          },
          bg: "border.strong",
          height: "var(--size)",
          transform: "translateX(calc(var(--center) - var(--size) / 2))",
          transitionDuration: "0.2s",
          transitionProperty: "transform, width, height, background",
          width: "var(--size)",
        },
        ios: {
          _checked: { transform: "translateX(18px)" },
          bg: "control.knob",
          boxShadow: "sm",
          height: "22px",
          transition: "0.15s transform",
          width: "22px",
        },
      },
    },
  }),
  track: cva({
    base: {
      _focusVisible: {
        outline: "2px solid token(colors.accent.default)",
        outlineOffset: "2px",
      },
      borderRadius: "full",
      cursor: "pointer",
      flexShrink: 0,
      marginLeft: "auto",
    },
    variants: {
      platform: {
        android: {
          _checked: { bg: "accent.switch", borderColor: "accent.switch" },
          alignItems: "center",
          bg: "background.card",
          border: "2px solid token(colors.border.strong)",
          display: "flex",
          height: "32px",
          transition: "background 0.2s, border-color 0.2s",
          width: "52px",
        },
        ios: {
          _checked: { bg: "accent.switch" },
          bg: "fill.primary",
          display: "block",
          height: "26px",
          // The gap round the knob is the track's padding, not the knob's
          // margin: a Toggle's root is a block, and the margin would
          // collapse through it.
          padding: "2px",
          transition: "background 0.15s",
          width: "44px",
        },
      },
    },
  }),
};

function ToggleParts() {
  const platform = useDevice((state) => state.platform);
  return (
    <>
      <Switch.Control className={toggle.track({ platform })}>
        <Switch.Thumb className={toggle.thumb({ platform })} />
      </Switch.Control>
      <Switch.HiddenInput />
    </>
  );
}

// A switch on its own, named for a screen reader.
export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <Switch.Root
      checked={checked}
      onCheckedChange={(details) => {
        onChange(details.checked);
      }}
    >
      <Switch.Label className={srOnly}>{label}</Switch.Label>
      <ToggleParts />
    </Switch.Root>
  );
}

// A row whose control is an on and off switch, with a dot in the color a
// setting paints with when it has one. `detail` is a line under the label
// saying what switching it changes; the row is then a two-line row's
// height, as the platforms' switches with a subtitle.
export function SwitchRow({
  label,
  detail,
  checked,
  onChange,
  swatch,
  leading,
  symbol,
  className,
  disabled,
}: {
  label: ReactNode;
  detail?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  swatch?: string;
  // Before the label, as a ListRow's: a group's mark, or Android's symbol.
  leading?: ReactNode;
  symbol?: SymbolData;
  className?: string;
}) {
  const frame = useRowClass(detail !== undefined);
  const lead = useLead(leading, symbol);
  return (
    <Switch.Root
      checked={checked}
      className={cx(
        frame,
        disabled === true ? listRow.disabled : listRow.pressable,
        className
      )}
      data-list-row=""
      disabled={disabled}
      onCheckedChange={(details) => {
        onChange(details.checked);
      }}
    >
      {swatch && (
        <span className={listRow.leading}>
          <span
            aria-hidden="true"
            className={swatchStyle}
            style={{ background: swatch }}
          />
        </span>
      )}
      {lead && (
        <span className={listRow.leading} data-part="leading">
          {lead}
        </span>
      )}
      <Switch.Label className={cx(listRow.label, listRow.labelGrow)}>
        {label}
        {detail !== undefined && <small>{detail}</small>}
      </Switch.Label>
      <ToggleParts />
    </Switch.Root>
  );
}

// Adding one more to a list, as the last row of its card or a card of its
// own: a plus where an icon goes and the words after it, both in the
// accent, as iOS's add rows (リマインドを追加, パターンを追加). One that
// goes on to a page of its own ends in the chevron, as any such row. A
// list that takes no more turns it off, with a note under the list saying
// why.
export function AddRow({
  label,
  onClick,
  opensPage = false,
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  opensPage?: boolean;
  disabled?: boolean;
}) {
  const segmented = useContext(SegmentedContext);
  return (
    <ListRow
      arrow={opensPage}
      className={listRow.adds}
      disabled={disabled}
      label={label}
      leading={segmented ? undefined : <Plus aria-hidden="true" size={20} />}
      onClick={onClick}
      symbol={addSymbol}
    />
  );
}
