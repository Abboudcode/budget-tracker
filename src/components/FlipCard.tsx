import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

const ACCENT = '#315b7d';

/**
 * v26: the breakdown payload a card can carry. When present, the
 * card's BACK shows a "See details ›" affordance under the number;
 * tapping it opens a breakdown sheet (rendered by App) listing the
 * individual payments inside the card's total, with their dates.
 * Amounts and dates are pre-formatted display strings — FlipCard
 * itself knows no budget logic.
 */
export type BreakdownLine = {
  /** Payment name (left side of the line). */
  name: string;
  /** Right-side value: a formatted amount, or a plain value for the
   *  simple "Paycheck (each)" rows (e.g. "Every 2 weeks"). */
  amount: string;
  /** The payment's date, formatted (MM-DD-YYYY), when it has one. */
  date?: string;
  /** Small sub-label shown with the date (category, type, "Card payment", …). */
  sub?: string;
};

export type BreakdownSection = {
  /** Optional group subheading (Total spending: Bills / Extra spending / Credit card used). */
  heading?: string;
  lines: BreakdownLine[];
};

export type CardDetails = {
  /** Sheet title — the card's own title. */
  title: string;
  /** The card's total, formatted — shown in a header row on the sheet. */
  total: string;
  sections: BreakdownSection[];
};

/**
 * Dashboard flip card.
 *
 * FRONT: only the title (e.g. "Total income") + a small "Tap to flip" hint.
 * No number and no masked dots — just the words, so nothing about the
 * amount can be seen by anyone looking at the screen.
 *
 * BACK: the title small at the top + the big number. Tap again to flip back.
 * When the card carries a details payload (v26), the back also shows a
 * "See details ›" button under the number; it is a nested Pressable, so
 * its tap opens the breakdown sheet and does NOT flip the card back.
 *
 * Flip state is owned by the parent (the revealedIds set in App): flipped
 * means revealed, so the header "Hide all" button flips every card back to
 * its front. State is in-memory only — all cards start on the front.
 *
 * v28: with `titleOnlyBack`, the back shows only the title as a heading —
 * the mode the Bills tab's navigation flip cards use (their flip state is
 * owned separately in App, not by revealedIds; see the prop's doc).
 */
/**
 * v30: the badge icons for the Bills tab's two navigation cards,
 * built from plain Views (no emoji, no dependencies): a white circle
 * with a navy "+" for "Add new Bill", a navy circle with a white
 * list (dot + line rows) for "Bill Total this month". They give the
 * full-page fill cards a centerpiece so they no longer read as
 * empty white boxes.
 *
 * v31: the same treatment for the Pay & Income tab's two navigation
 * cards, in the INVERSE color scheme (Bills is navy-on-top, Pay &
 * Income is white-on-top): a navy circle with a white CALENDAR
 * (rounded square + two top tabs + dot rows) for "Paycheck", a
 * white circle with a navy MONEY-IN glyph (a down arrow pointing
 * into a tray) for "Income".
 *
 * v32: the money-in glyph read as a DOWNLOAD button (his words), so
 * the "Add income" card's badge is now a WALLET with an arrow going
 * into it: a navy arrow (shaft + triangle head) dropping into the
 * top of a navy wallet — a rounded rectangle wider than tall, with
 * a white card-slot line near its top and a white clasp dot on its
 * right side.
 *
 * v33: the same treatment for the Expenses tab's two navigation
 * cards, in the Bills scheme (navy-on-top): a white circle with a
 * navy RECEIPT (filled rounded rectangle, two white text lines,
 * white triangle notches cut into its bottom edge so it reads as
 * torn paper) for "Add Expenses", a navy circle with a white BAR
 * CHART (three bars of different heights on a baseline) for
 * "Show Expenses".
 *
 * v34: the Cards tab gets THREE navigation cards (thirds of the
 * tab): a white circle with a navy CREDIT CARD (rounded rectangle,
 * stripe across the top, small chip) for "Credit Cards", a navy
 * circle with a white PRICE TAG (a diamond — a square rotated
 * 45° — with a navy hole dot near its top corner) for "Credit
 * card used this month", and a white circle with a navy
 * CALCULATOR (rounded rectangle, screen line, dot grid) for
 * "Total Credit Cards".
 *
 * v35: the v34 fronts were dressed at the two-card size (72pt
 * badge, 28pt title, 10pt gaps), but a Cards card is only a THIRD
 * of the tab tall — the middle card's front (badge + the long
 * title wrapping to two lines + live line + hint) overflowed its
 * face: his screenshot showed the badge circle clipped at the
 * card's top edge and no "Tap to flip" at all ("Middle one
 * doesn't work good"). The `navCompact` treatment shrinks the
 * front for the three Cards cards only: 54pt badge circle with
 * the glyph scaled to 0.75, 21pt title, 6pt gaps, 12pt subline,
 * 6pt face padding — worst case (two title lines) 164pt against
 * a ~195pt third on a standard iPhone, so everything fits with
 * room to spare. The two-card tabs keep the full-size dressing.
 *
 * v38: the Cards fronts are polished to ONE uniform rhythm (his
 * ask: "make this page with perfect and good design"). The title
 * no longer shrinks per card (adjustsFontSizeToFit is off in
 * navCompact mode) — all three titles render at the same fixed
 * 21pt, and the long middle title wraps to two centered lines at
 * that size. The vertical rhythm is identical on all three
 * fronts (6pt gaps: badge → title → subline → hint), the hint
 * grows to 12pt, the badge circles carry a soft shadow, and App
 * draws a hairline divider at the two seams. Fit re-check at the
 * fixed size, worst case two title lines: 12 padding + 54 badge
 * + 6 + 52 title + 6 + 15 subline + 6 + 15 hint (12pt) = 166pt,
 * against a ~207pt third on his phone (the v38 header is shorter
 * than v35's — the back-button row is gone) — ~41pt spare.
 *
 * v39: the DASHBOARD cards get their own dressing (his words:
 * "page feel like missing a good design, I still feel it cheap").
 * A new `badgeIcon` prop — separate from the nav `frontIcon`, so
 * nav sizing/behavior is untouched — puts a small 42pt NAVY
 * circle with a WHITE glyph above the title on the front (the
 * glyphs below are white-on-navy variants of the nav glyphs,
 * plus a new 'check'). And the non-fill wraps carry a SOFT
 * SHADOW so the grid cards lift off the page background: the
 * shadow lives on the wrap, whose overflow:'hidden' moved down
 * to the press (which already clipped the faces) — fill wraps
 * keep overflow hidden and get NO shadow, so the edge-to-edge
 * tab seams stay clean. Grid heights grow to fit the badge:
 * normal 104 → 126, tall 128 → 148 (front worst case: 20
 * padding + 42 badge + 3 gap + ~40 two-line title + 3 gap +
 * 13 hint = 121 ≤ 126; backs unchanged in content, just taller).
 */
function PlusBadge() {
  return (
    <View style={[styles.badge, styles.badgeLight]}>
      <View style={styles.plusWrap}>
        <View style={styles.plusH} />
        <View style={styles.plusV} />
      </View>
    </View>
  );
}

function ListBadge() {
  return (
    <View style={[styles.badge, styles.badgeDark]}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.listRow}>
          <View style={styles.listDot} />
          <View style={styles.listLine} />
        </View>
      ))}
    </View>
  );
}

function CalendarBadge() {
  return (
    <View style={[styles.badge, styles.badgeDark]}>
      <View style={styles.calWrap}>
        <View style={[styles.calTab, styles.calTabLeft]} />
        <View style={[styles.calTab, styles.calTabRight]} />
        <View style={styles.calBox}>
          {[0, 1].map((r) => (
            <View key={r} style={styles.calDotRow}>
              {[0, 1, 2].map((c) => (
                <View key={c} style={styles.calDot} />
              ))}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

function WalletBadge() {
  return (
    <View style={[styles.badge, styles.badgeLight]}>
      <View style={styles.walletWrap}>
        <View style={styles.walletShaft} />
        <View style={styles.walletHead} />
        <View style={styles.walletBody}>
          <View style={styles.walletSlot} />
          <View style={styles.walletClasp} />
        </View>
      </View>
    </View>
  );
}

function ReceiptBadge() {
  return (
    <View style={[styles.badge, styles.badgeLight]}>
      <View style={styles.receiptWrap}>
        <View style={styles.receiptBody}>
          <View style={[styles.receiptLine, styles.receiptLineLong]} />
          <View style={[styles.receiptLine, styles.receiptLineShort]} />
        </View>
        <View style={styles.receiptTeeth}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.receiptTooth} />
          ))}
        </View>
      </View>
    </View>
  );
}

function CardBadge({ compact }: { compact?: boolean }) {
  return (
    <View style={[styles.badge, styles.badgeLight, compact && styles.badgeCompact]}>
      <View style={[styles.ccGlyph, compact && styles.ccGlyphC]}>
        <View style={[styles.ccStripe, compact && styles.ccStripeC]} />
        <View style={[styles.ccChip, compact && styles.ccChipC]} />
        <View style={[styles.ccLine, compact && styles.ccLineC]} />
      </View>
    </View>
  );
}

function TagBadge({ compact }: { compact?: boolean }) {
  return (
    <View style={[styles.badge, styles.badgeDark, compact && styles.badgeCompact]}>
      <View style={[styles.tagWrap, compact && styles.tagWrapC]}>
        <View style={[styles.tagBody, compact && styles.tagBodyC]}>
          <View style={[styles.tagHole, compact && styles.tagHoleC]} />
        </View>
      </View>
    </View>
  );
}

function CalcBadge({ compact }: { compact?: boolean }) {
  return (
    <View style={[styles.badge, styles.badgeLight, compact && styles.badgeCompact]}>
      <View style={[styles.calcBody, compact && styles.calcBodyC]}>
        <View style={[styles.calcScreen, compact && styles.calcScreenC]} />
        {[0, 1].map((r) => (
          <View key={r} style={[styles.calcDotRow, compact && styles.calcDotRowC]}>
            {[0, 1, 2].map((c) => (
              <View key={c} style={[styles.calcDot, compact && styles.calcDotC]} />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

function ChartBadge() {
  return (
    <View style={[styles.badge, styles.badgeDark]}>
      <View style={styles.chartWrap}>
        <View style={styles.chartBars}>
          <View style={[styles.chartBar, styles.chartBarLow]} />
          <View style={[styles.chartBar, styles.chartBarHigh]} />
          <View style={[styles.chartBar, styles.chartBarMid]} />
        </View>
        <View style={styles.chartBase} />
      </View>
    </View>
  );
}

/**
 * v39: the DASHBOARD badge — a small 42pt navy circle with a
 * white glyph, rendered above the title on a Dashboard card's
 * front via the `badgeIcon` prop. The glyphs are white-on-navy
 * variants of the nav glyphs above, drawn at ~0.58× inside the
 * smaller circle: where the nav version is a navy glyph (wallet,
 * receipt, card, calc), the dashboard version is a WHITE shape
 * with navy details; where the nav version is already a white
 * glyph (list, calendar, tag, chart), it is the same drawing,
 * smaller. 'check' is new (Auto Pay): a white checkmark built
 * from two rotated bars meeting at a vertex.
 */
export type DashIcon = 'list' | 'tag' | 'calendar' | 'wallet' | 'receipt' | 'check' | 'card' | 'chart' | 'calc';

function DashBadge({ icon }: { icon: DashIcon }) {
  return (
    <View style={styles.dashBadge}>
      {icon === 'list' ? (
        <View style={styles.dashListWrap}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.dashListRow}>
              <View style={styles.dashListDot} />
              <View style={styles.dashListLine} />
            </View>
          ))}
        </View>
      ) : icon === 'tag' ? (
        <View style={styles.dashTagWrap}>
          <View style={styles.dashTagBody}>
            <View style={styles.dashTagHole} />
          </View>
        </View>
      ) : icon === 'calendar' ? (
        <View style={styles.dashCalWrap}>
          <View style={[styles.dashCalTab, styles.dashCalTabLeft]} />
          <View style={[styles.dashCalTab, styles.dashCalTabRight]} />
          <View style={styles.dashCalBox}>
            {[0, 1].map((r) => (
              <View key={r} style={styles.dashCalDotRow}>
                {[0, 1, 2].map((c) => (
                  <View key={c} style={styles.dashCalDot} />
                ))}
              </View>
            ))}
          </View>
        </View>
      ) : icon === 'wallet' ? (
        <View style={styles.dashWalletBody}>
          <View style={styles.dashWalletSlot} />
          <View style={styles.dashWalletClasp} />
        </View>
      ) : icon === 'receipt' ? (
        <View style={styles.dashReceiptWrap}>
          <View style={styles.dashReceiptBody}>
            <View style={[styles.dashReceiptLine, styles.dashReceiptLineLong]} />
            <View style={[styles.dashReceiptLine, styles.dashReceiptLineShort]} />
          </View>
          <View style={styles.dashReceiptTeeth}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={styles.dashReceiptTooth} />
            ))}
          </View>
        </View>
      ) : icon === 'check' ? (
        <View style={styles.dashCheckWrap}>
          <View style={styles.dashCheckShort} />
          <View style={styles.dashCheckLong} />
        </View>
      ) : icon === 'card' ? (
        <View style={styles.dashCcBody}>
          <View style={styles.dashCcStripe} />
          <View style={styles.dashCcChip} />
          <View style={styles.dashCcLine} />
        </View>
      ) : icon === 'chart' ? (
        <View style={styles.dashChartWrap}>
          <View style={styles.dashChartBars}>
            <View style={[styles.dashChartBar, styles.dashChartBarLow]} />
            <View style={[styles.dashChartBar, styles.dashChartBarHigh]} />
            <View style={[styles.dashChartBar, styles.dashChartBarMid]} />
          </View>
          <View style={styles.dashChartBase} />
        </View>
      ) : (
        <View style={styles.dashCalcBody}>
          <View style={styles.dashCalcScreen} />
          {[0, 1].map((r) => (
            <View key={r} style={styles.dashCalcDotRow}>
              {[0, 1, 2].map((c) => (
                <View key={c} style={styles.dashCalcDot} />
              ))}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

export default function FlipCard({ title, value, flipped, onToggle, small, tint, subtext, wide, details, onSeeDetails, titleOnlyBack, fill, frontIcon, frontSubline, frontDark, backLight, navCompact, badgeIcon }: {
  title: string;
  value: string;
  flipped: boolean;
  onToggle: () => void;
  /** v30: badge icon centered above the title on the FRONT — 'plus'
   *  (white circle, navy +) or 'list' (navy circle, white list).
   *  Used by the Bills tab's two navigation cards; also bumps the
   *  front title to ~28pt and loosens the front's vertical gap.
   *  v31: 'calendar' (navy circle, white calendar) for the Pay &
   *  Income tab's "Paycheck" card and 'moneyin' (white circle, navy
   *  down-arrow-into-tray) for its "Income" card.
   *  v32: 'moneyin' is replaced by 'wallet' (white circle, navy
   *  wallet with an arrow going into its top) for the renamed
   *  "Add income" card — the tray glyph read as a download button.
   *  v33: 'receipt' (white circle, navy receipt with a torn bottom
   *  edge) for the Expenses tab's "Add Expenses" card and 'chart'
   *  (navy circle, white bar chart) for its "Show Expenses" card.
   *  v34: 'card' (white circle, navy credit card) for the Cards
   *  tab's "Credit Cards" card, 'tag' (navy circle, white price
   *  tag) for its "Credit card used this month" card, and 'calc'
   *  (white circle, navy calculator) for "Total Credit Cards". */
  frontIcon?: 'plus' | 'list' | 'calendar' | 'wallet' | 'receipt' | 'chart' | 'card' | 'tag' | 'calc';
  /** v30: one small line under the title on the FRONT (above the
   *  "Tap to flip" hint) — a static explainer on "Add new Bill",
   *  the live bills count line on "Bill Total this month". */
  frontSubline?: string;
  /** v30: navy FRONT face (app navy bg, white title/subline/hint).
   *  Used by "Add new Bill"; its title-only back is the default
   *  navy back, so the card is navy on both faces. */
  frontDark?: boolean;
  /** v30: white BACK face with the title in navy instead of the
   *  default navy back with a white title. Used by "Bill Total
   *  this month" (with `titleOnlyBack`), so that card is white on
   *  both faces. */
  backLight?: boolean;
  /** v28: the back face shows ONLY the title as a heading — no
   *  number, no subtext, no "See details", no "Tap to flip back"
   *  hint. Used by the Bills tab's two navigation flip cards, whose
   *  flip is transient: the tap flips the card and opens a full page,
   *  and the parent resets the flip when the page closes. `value` is
   *  never rendered in this mode (pass ''). */
  titleOnlyBack?: boolean;
  /** v29: fill mode — the card stretches to fill its flex parent
   *  (flex:1, full width, NO fixed height, square corners) instead of
   *  sitting in a grid at a fixed height. The faces are absolutely
   *  positioned inside the press area, so they stretch with the wrap
   *  and the flip animation works unchanged at any size. Used by the
   *  Bills tab's two navigation cards, which split the whole tab
   *  area between them — top half / bottom half, no spaces. */
  fill?: boolean;
  /** Smaller card (used for spending-by-category). */
  small?: boolean;
  /** Full-width card (v24: "Other income", "Credit card used this month"). */
  wide?: boolean;
  /** Subtle back-face tint for Money left: 'good' (positive) or 'danger'. */
  tint?: 'good' | 'danger';
  /** Optional small text under the value on the back (e.g. payday dates). */
  subtext?: string;
  /** v35: compact navigation front — for tabs whose fill cards
   *  are only a THIRD of the screen tall (the Cards tab's three
   *  cards). Shrinks the front dressing so badge + title (even
   *  wrapped to two lines) + subline + "Tap to flip" all fit
   *  inside the third: 54pt badge circle (the 'card' / 'tag' /
   *  'calc' glyphs scale to 0.75), 21pt title, 6pt gaps, 12pt
   *  subline, 6pt face vertical padding. The two-card tabs
   *  (Bills, Pay & Income, Expenses) don't pass it and keep the
   *  full-size v30 dressing. The back is untouched (titleOnlyBack
   *  at 25pt is at most ~82pt of content — fits any third).
   *  v38: in this mode the front title is a FIXED 21pt
   *  (adjustsFontSizeToFit off) so all three Cards titles match,
   *  the hint is 12pt, and the badge circle gets a soft shadow —
   *  one uniform rhythm across the three fronts. */
  navCompact?: boolean;
  /** v39: DASHBOARD front badge — a small 42pt navy circle with a
   *  white glyph above the title (see DashBadge). Separate from
   *  the nav `frontIcon` so nav-card sizing and behavior are
   *  untouched; only the Dashboard grid cards pass it. Mapping
   *  (in App): list = Total bill/credit, tag = Total Extra
   *  spending, calendar = the paycheck cards, wallet = the
   *  income cards, receipt = Unpaid bills, check = Auto Pay,
   *  card = Credit card used this month, chart = Total spending,
   *  calc = Total debt. */
  badgeIcon?: DashIcon;
  /** v26: breakdown payload — when set (with onSeeDetails), the back
   *  shows "See details ›" under the number. */
  details?: CardDetails;
  /** v26: opens the breakdown sheet for this card's details. */
  onSeeDetails?: (details: CardDetails) => void;
}) {
  const anim = useRef(new Animated.Value(flipped ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: flipped ? 1 : 0,
      duration: 400,
      useNativeDriver: true,
    }).start();
  }, [anim, flipped]);

  const frontRotate = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });
  const backRotate = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['180deg', '360deg'],
  });

  const backBg = backLight ? '#ffffff' : tint === 'good' ? '#f0fdf4' : tint === 'danger' ? '#fef2f2' : ACCENT;
  const backTitleColor = tint ? '#64748b' : '#cbd5e1';
  const backValueColor = tint === 'good' ? '#15803d' : tint === 'danger' ? '#b91c1c' : '#ffffff';
  const backSubColor = tint ? '#64748b' : '#e8f0f7';

  // Cards whose back carries a detail line (payday dates, "Negative =
  // credit") get extra height so title + value + detail + hint all fit
  // INSIDE the card — the v8 layout overflowed the fixed 104pt height and
  // the unclipped faces spilled ghost text above/below the card.
  // v26: a "See details ›" row on the back needs the same extra room.
  const hasDetails = !!details && !!onSeeDetails;
  const tall = (!!subtext || hasDetails) && !small;
  const smallTall = small && hasDetails;

  return (
    <View style={[styles.wrap, !fill && styles.wrapShadow, !fill && (small ? (smallTall ? styles.wrapSmallTall : styles.wrapSmall) : tall ? styles.wrapTall : styles.wrapNormal), wide && styles.wrapWide, fill && styles.wrapFill]}>
      <Pressable onPress={onToggle} style={[styles.press, fill && styles.square]}>
        <Animated.View
          style={[
            styles.face, styles.front, fill && styles.square, frontIcon && styles.faceRoomy,
            navCompact && styles.faceCompact,
            frontDark && { backgroundColor: ACCENT, borderColor: ACCENT },
            { transform: [{ perspective: 1000 }, { rotateY: frontRotate }] },
          ]}
        >
          {badgeIcon ? <DashBadge icon={badgeIcon} /> : frontIcon === 'plus' ? <PlusBadge /> : frontIcon === 'list' ? <ListBadge /> : frontIcon === 'calendar' ? <CalendarBadge /> : frontIcon === 'wallet' ? <WalletBadge /> : frontIcon === 'receipt' ? <ReceiptBadge /> : frontIcon === 'chart' ? <ChartBadge /> : frontIcon === 'card' ? <CardBadge compact={!!navCompact} /> : frontIcon === 'tag' ? <TagBadge compact={!!navCompact} /> : frontIcon === 'calc' ? <CalcBadge compact={!!navCompact} /> : null}
          <Text style={[styles.frontTitle, small && styles.frontTitleSmall, fill && styles.frontTitleFill, frontIcon && styles.frontTitleNav, navCompact && styles.frontTitleNavCompact, frontDark && { color: '#ffffff' }]} numberOfLines={2} adjustsFontSizeToFit={!navCompact}>{title}</Text>
          {frontSubline ? (
            <Text style={[styles.frontSubline, navCompact && styles.frontSublineCompact, { color: frontDark ? 'rgba(255,255,255,0.85)' : '#64748b' }]} numberOfLines={2}>{frontSubline}</Text>
          ) : null}
          <Text style={[styles.hint, navCompact && styles.hintCompact, frontDark && { color: 'rgba(255,255,255,0.7)' }]}>Tap to flip</Text>
        </Animated.View>
        <Animated.View
          style={[
            styles.face, styles.back, fill && styles.square,
            { backgroundColor: backBg },
            backLight && { borderColor: '#e2e8f0' },
            { transform: [{ perspective: 1000 }, { rotateY: backRotate }] },
          ]}
        >
          {titleOnlyBack ? (
            <Text
              style={[styles.backValue, fill && styles.backValueFill, { color: backLight ? ACCENT : backValueColor }]}
              numberOfLines={2}
              adjustsFontSizeToFit
            >
              {title}
            </Text>
          ) : (
            <>
              <Text style={[styles.backTitle, { color: backTitleColor }]} numberOfLines={2}>{title}</Text>
              <Text
                style={[styles.backValue, small && styles.backValueSmall, { color: backValueColor }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {value}
              </Text>
              {subtext ? (
                <Text style={[styles.backSub, { color: backSubColor }]} numberOfLines={2}>{subtext}</Text>
              ) : null}
              {hasDetails ? (
                <Pressable
                  onPress={() => onSeeDetails(details)}
                  hitSlop={6}
                  style={[styles.seeDetailsBtn, { backgroundColor: tint ? '#e2e8f0' : 'rgba(255,255,255,0.22)' }]}
                >
                  <Text style={[styles.seeDetailsText, { color: tint ? ACCENT : '#ffffff' }]}>See details ›</Text>
                </Pressable>
              ) : null}
              <Text style={[styles.hint, { color: backSubColor }]}>Tap to flip back</Text>
            </>
          )}
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '48%',
    flexGrow: 1,
    borderRadius: 12,
    // v39: overflow:'hidden' no longer lives here — it moved to
    // the press (which already clipped the faces to the rounded
    // rect), so the wrap is free to cast the soft shadow below.
    // Fill wraps re-add it in wrapFill.
  },
  // v39: soft shadow for the non-fill (Dashboard grid) cards —
  // navy-tinted, low opacity, so the cards lift off the page
  // background instead of sitting flat ("I still feel it cheap").
  // The white backgroundColor is invisible (the faces cover the
  // whole wrap) and lets Android's elevation cast a shadow.
  wrapShadow: {
    backgroundColor: '#ffffff',
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.10, shadowRadius: 8, elevation: 3,
  },
  // v39: heights grow for the dashboard badge (42 badge + gaps):
  // normal 104 → 126, tall 128 → 148.
  wrapNormal: { height: 126 },
  wrapTall: { height: 148 },
  wrapSmall: { height: 92 },
  wrapSmallTall: { height: 116 },
  wrapWide: { width: '100%' },
  // v29 fill mode: flex:1 in the parent, full width, no fixed height,
  // square corners so two filled cards meet edge to edge with no
  // notches of background showing at rounded corners.
  // v39: fill wraps keep the old overflow:'hidden' clipping (and
  // get no shadow — the tab seams stay edge to edge).
  wrapFill: { width: '100%', flex: 1, borderRadius: 0, overflow: 'hidden' },
  square: { borderRadius: 0 },
  frontTitleFill: { fontSize: 21 },
  backValueFill: { fontSize: 25 },
  // v30: navigation-card front dressing — bigger title, a subline,
  // roomier spacing, and the 72pt badge circles with their glyphs.
  frontTitleNav: { fontSize: 28 },
  frontSubline: { fontSize: 13, textAlign: 'center' },
  faceRoomy: { gap: 10 },
  // v35: the compact navigation treatment (navCompact) — the front
  // face's gaps shrink 10 → 6 and its vertical padding 10 → 6, the
  // title 28 → 21, the subline 13 → 12, and the badge circle
  // 72 → 54, so a third-of-the-tab card's whole front fits inside
  // its face (see the v35 note at the top of this file).
  faceCompact: { gap: 6, paddingVertical: 6 },
  frontTitleNavCompact: { fontSize: 21 },
  frontSublineCompact: { fontSize: 12 },
  // v38: in compact mode the "Tap to flip" hint grows 10 → 12pt
  // for legibility (the compact face's one rhythm: badge → title
  // → subline → hint, all at the same 6pt gaps).
  hintCompact: { fontSize: 12 },
  badge: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  // v38: the compact badge circles (only the three Cards-tab
  // badges use badgeCompact) get a soft shadow so they lift off
  // the card face.
  badgeCompact: {
    width: 54, height: 54, borderRadius: 27,
    shadowColor: '#000000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18, shadowRadius: 3, elevation: 3,
  },
  badgeLight: { backgroundColor: '#ffffff' },
  badgeDark: { backgroundColor: ACCENT, gap: 6 },
  plusWrap: { width: 28, height: 28 },
  plusH: { position: 'absolute', left: 0, top: 11, width: 28, height: 6, borderRadius: 3, backgroundColor: ACCENT },
  plusV: { position: 'absolute', left: 11, top: 0, width: 6, height: 28, borderRadius: 3, backgroundColor: ACCENT },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  listDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#ffffff' },
  listLine: { width: 22, height: 4, borderRadius: 2, backgroundColor: '#ffffff' },
  // v31: the calendar glyph (inside the navy badge) — a white-outline
  // rounded square with two white tabs sticking up over its top edge
  // and two rows of three white dots inside.
  calWrap: { width: 30, height: 30 },
  calTab: { position: 'absolute', top: 0, width: 4, height: 8, borderRadius: 2, backgroundColor: '#ffffff', zIndex: 1 },
  calTabLeft: { left: 6 },
  calTabRight: { right: 6 },
  calBox: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: 25,
    borderWidth: 2.5, borderColor: '#ffffff', borderRadius: 5,
    alignItems: 'center', justifyContent: 'center', gap: 4, paddingTop: 2,
  },
  calDotRow: { flexDirection: 'row', gap: 4 },
  calDot: { width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: '#ffffff' },
  // v32: the wallet glyph (inside the white badge) — a navy down
  // arrow (shaft + border-trick triangle head) whose tip touches
  // the top edge of a navy WALLET below it, so the arrow reads as
  // going INTO the wallet. The wallet is a rounded rectangle wider
  // than tall (36×20) with a white card-slot line near its top and
  // a white clasp dot on its right side — a wallet receiving money,
  // not the v31 download tray it replaces.
  walletWrap: { width: 40, height: 38 },
  walletShaft: { position: 'absolute', top: 0, left: 17, width: 6, height: 10, borderRadius: 3, backgroundColor: ACCENT },
  walletHead: {
    position: 'absolute', top: 9, left: 12, width: 0, height: 0,
    borderLeftWidth: 8, borderRightWidth: 8, borderTopWidth: 9,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: ACCENT,
  },
  walletBody: {
    position: 'absolute', bottom: 0, left: 2, width: 36, height: 20,
    borderRadius: 5, backgroundColor: ACCENT,
  },
  walletSlot: { position: 'absolute', top: 3, left: 6, width: 14, height: 2.5, borderRadius: 1.25, backgroundColor: 'rgba(255,255,255,0.55)' },
  walletClasp: { position: 'absolute', top: 7, right: 5, width: 6, height: 6, borderRadius: 3, backgroundColor: '#ffffff' },
  // v33: the receipt glyph (inside the white badge) — a navy filled
  // rounded rectangle with two white text lines, and a row of white
  // upward triangles along its bottom edge: their wedges cut into
  // the navy so the bottom reads as a torn/zigzag paper edge. (The
  // teeth are badge-white on the white circle, so only the notches
  // they cut into the navy body are visible.)
  receiptWrap: { width: 28, height: 32 },
  receiptBody: {
    position: 'absolute', top: 0, left: 1, width: 26, height: 30,
    borderRadius: 3, backgroundColor: ACCENT,
  },
  receiptLine: { position: 'absolute', left: 6, height: 2.5, borderRadius: 1.25, backgroundColor: 'rgba(255,255,255,0.9)' },
  receiptLineLong: { top: 6, width: 13 },
  receiptLineShort: { top: 12, width: 9 },
  receiptTeeth: { position: 'absolute', left: 1, bottom: 2, width: 26, flexDirection: 'row' },
  receiptTooth: {
    width: 0, height: 0,
    borderLeftWidth: 3.25, borderRightWidth: 3.25, borderBottomWidth: 6,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: '#ffffff',
  },
  // v33: the bar-chart glyph (inside the navy badge) — three white
  // vertical bars of different heights standing on a white baseline.
  chartWrap: { alignItems: 'center' },
  chartBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  chartBar: { width: 6, borderRadius: 1.5, backgroundColor: '#ffffff' },
  chartBarLow: { height: 9 },
  chartBarHigh: { height: 17 },
  chartBarMid: { height: 13 },
  chartBase: { width: 30, height: 2.5, borderRadius: 1.25, backgroundColor: '#ffffff', marginTop: 3 },
  // v34: the credit-card glyph (inside the white badge) — a navy
  // rounded rectangle with a white stripe across its top and a
  // small white chip + line near the bottom, like a real card.
  ccGlyph: { width: 36, height: 25, borderRadius: 4, backgroundColor: ACCENT, overflow: 'hidden' },
  ccStripe: { position: 'absolute', top: 4, left: 0, right: 0, height: 5, backgroundColor: 'rgba(255,255,255,0.9)' },
  ccChip: { position: 'absolute', left: 5, bottom: 4, width: 8, height: 6, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.9)' },
  ccLine: { position: 'absolute', left: 17, bottom: 6, width: 13, height: 2.5, borderRadius: 1.25, backgroundColor: 'rgba(255,255,255,0.55)' },
  // v35: compact (0.75×) variants of the three Cards-tab glyphs,
  // used with navCompact so the glyphs sit proportionally inside
  // the 54pt badge circle — same designs, just scaled.
  ccGlyphC: { width: 27, height: 19, borderRadius: 3 },
  ccStripeC: { top: 3, height: 4 },
  ccChipC: { left: 4, bottom: 3, width: 6, height: 5, borderRadius: 1 },
  ccLineC: { left: 13, bottom: 4, width: 10, height: 2 },
  // v34: the price-tag glyph (inside the navy badge) — a white
  // square rotated 45° (a diamond tag) with a navy hole dot near
  // the corner that points up.
  tagWrap: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  tagBody: {
    width: 22, height: 22, borderRadius: 5, backgroundColor: '#ffffff',
    transform: [{ rotate: '45deg' }],
  },
  tagHole: { position: 'absolute', top: 3, left: 3, width: 5, height: 5, borderRadius: 2.5, backgroundColor: ACCENT },
  tagWrapC: { width: 24, height: 24 },
  tagBodyC: { width: 17, height: 17, borderRadius: 4 },
  tagHoleC: { top: 2, left: 2, width: 4, height: 4, borderRadius: 2 },
  // v34: the calculator glyph (inside the white badge) — a navy
  // rounded rectangle with a white screen line near the top and
  // two rows of three white dots under it.
  calcBody: {
    width: 25, height: 33, borderRadius: 4, backgroundColor: ACCENT,
    alignItems: 'center', paddingTop: 5, gap: 4,
  },
  calcScreen: { width: 15, height: 5, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.9)' },
  calcDotRow: { flexDirection: 'row', gap: 3.5 },
  calcDot: { width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.9)' },
  calcBodyC: { width: 19, height: 25, borderRadius: 3, paddingTop: 4, gap: 3 },
  calcScreenC: { width: 11, height: 4, borderRadius: 1 },
  calcDotRowC: { gap: 3 },
  calcDotC: { width: 2.5, height: 2.5, borderRadius: 1.25 },
  // v39: the dashboard badge — a 42pt navy circle, and its white
  // glyphs at ~0.58× of the nav versions (see DashBadge).
  dashBadge: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: ACCENT,
    alignItems: 'center', justifyContent: 'center',
  },
  // list: three white dot + line rows.
  dashListWrap: { gap: 3.5 },
  dashListRow: { flexDirection: 'row', alignItems: 'center', gap: 3.5 },
  dashListDot: { width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: '#ffffff' },
  dashListLine: { width: 15, height: 3, borderRadius: 1.5, backgroundColor: '#ffffff' },
  // tag: a white diamond with a navy hole near its top corner.
  dashTagWrap: { width: 21, height: 21, alignItems: 'center', justifyContent: 'center' },
  dashTagBody: {
    width: 16, height: 16, borderRadius: 4, backgroundColor: '#ffffff',
    transform: [{ rotate: '45deg' }],
  },
  dashTagHole: { position: 'absolute', top: 2.5, left: 2.5, width: 4, height: 4, borderRadius: 2, backgroundColor: ACCENT },
  // calendar: white-outline box, two tabs over the top, dot rows.
  dashCalWrap: { width: 21, height: 21 },
  dashCalTab: { position: 'absolute', top: 0, width: 3, height: 6, borderRadius: 1.5, backgroundColor: '#ffffff', zIndex: 1 },
  dashCalTabLeft: { left: 4.5 },
  dashCalTabRight: { right: 4.5 },
  dashCalBox: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: 18,
    borderWidth: 2, borderColor: '#ffffff', borderRadius: 4,
    alignItems: 'center', justifyContent: 'center', gap: 3, paddingTop: 1.5,
  },
  dashCalDotRow: { flexDirection: 'row', gap: 3 },
  dashCalDot: { width: 2.5, height: 2.5, borderRadius: 1.25, backgroundColor: '#ffffff' },
  // wallet: a white rounded rectangle with a navy slot line and
  // clasp dot (the nav wallet inverted — no arrow; this is the
  // wallet itself, for money already in).
  dashWalletBody: { width: 25, height: 15, borderRadius: 4, backgroundColor: '#ffffff' },
  dashWalletSlot: { position: 'absolute', top: 2.5, left: 4, width: 10, height: 2, borderRadius: 1, backgroundColor: 'rgba(49,91,125,0.5)' },
  dashWalletClasp: { position: 'absolute', top: 5, right: 3.5, width: 4.5, height: 4.5, borderRadius: 2.25, backgroundColor: ACCENT },
  // receipt: a white slip with navy lines and navy teeth cut
  // into its bottom edge (the teeth are circle-navy, so the
  // bottom reads as torn paper against the navy circle).
  dashReceiptWrap: { width: 19, height: 23 },
  dashReceiptBody: {
    position: 'absolute', top: 0, left: 0.5, width: 18, height: 22,
    borderRadius: 2.5, backgroundColor: '#ffffff',
  },
  dashReceiptLine: { position: 'absolute', left: 4, height: 2, borderRadius: 1, backgroundColor: ACCENT },
  dashReceiptLineLong: { top: 4.5, width: 9 },
  dashReceiptLineShort: { top: 9, width: 6 },
  dashReceiptTeeth: { position: 'absolute', left: 0.5, bottom: 0.5, width: 18, flexDirection: 'row' },
  dashReceiptTooth: {
    width: 0, height: 0,
    borderLeftWidth: 2.25, borderRightWidth: 2.25, borderBottomWidth: 4.5,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: ACCENT,
  },
  // check (new in v39): two white bars meeting at a vertex —
  // a short arm rotated +45° (right end down at the vertex) and
  // a long arm rotated −45° (rising to the upper right).
  dashCheckWrap: { width: 21, height: 15 },
  dashCheckShort: {
    position: 'absolute', left: 2.2, top: 5.2, width: 8, height: 3.4, borderRadius: 1.7,
    backgroundColor: '#ffffff', transform: [{ rotate: '45deg' }],
  },
  dashCheckLong: {
    position: 'absolute', left: 7.4, top: 3.4, width: 13, height: 3.4, borderRadius: 1.7,
    backgroundColor: '#ffffff', transform: [{ rotate: '-45deg' }],
  },
  // credit card: a white card with a navy stripe, chip and line.
  dashCcBody: { width: 25, height: 18, borderRadius: 3, backgroundColor: '#ffffff', overflow: 'hidden' },
  dashCcStripe: { position: 'absolute', top: 3, left: 0, right: 0, height: 3.5, backgroundColor: ACCENT },
  dashCcChip: { position: 'absolute', left: 3.5, bottom: 3, width: 5.5, height: 4, borderRadius: 1, backgroundColor: ACCENT },
  dashCcLine: { position: 'absolute', left: 12, bottom: 4, width: 9, height: 2, borderRadius: 1, backgroundColor: 'rgba(49,91,125,0.5)' },
  // bar chart: three white bars on a white baseline.
  dashChartWrap: { alignItems: 'center' },
  dashChartBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  dashChartBar: { width: 4.5, borderRadius: 1.25, backgroundColor: '#ffffff' },
  dashChartBarLow: { height: 6.5 },
  dashChartBarHigh: { height: 12 },
  dashChartBarMid: { height: 9.5 },
  dashChartBase: { width: 21, height: 2, borderRadius: 1, backgroundColor: '#ffffff', marginTop: 2.5 },
  // calculator: a white body with a navy screen and dot grid.
  dashCalcBody: {
    width: 18, height: 24, borderRadius: 3, backgroundColor: '#ffffff',
    alignItems: 'center', paddingTop: 3.5, gap: 3,
  },
  dashCalcScreen: { width: 11, height: 3.5, borderRadius: 1, backgroundColor: ACCENT },
  dashCalcDotRow: { flexDirection: 'row', gap: 2.5 },
  dashCalcDot: { width: 2.5, height: 2.5, borderRadius: 1.25, backgroundColor: ACCENT },
  seeDetailsBtn: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  seeDetailsText: { fontSize: 12, fontWeight: '700' },
  press: { flex: 1, overflow: 'hidden', borderRadius: 12 },
  face: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backfaceVisibility: 'hidden',
    overflow: 'hidden',
    gap: 3,
  },
  front: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  back: {
    borderWidth: 1,
    borderColor: 'transparent',
  },
  frontTitle: {
    color: ACCENT,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  frontTitleSmall: { fontSize: 14 },
  hint: { fontSize: 10, color: '#94a3b8' },
  backTitle: { fontSize: 11, fontWeight: '600', textAlign: 'center' },
  backValue: { fontSize: 21, fontWeight: '800', textAlign: 'center' },
  backValueSmall: { fontSize: 18 },
  backSub: { fontSize: 10, textAlign: 'center' },
});
