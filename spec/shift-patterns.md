# Shift patterns

What a person's shift patterns are and how entering them behaves. The web prototype (`packages/prototype/src/lib/design-patterns.ts`) follows this; the native apps and `proto/` will too.

## A pattern

Each person has their own list of patterns, in their order. ポチポチ入力 shows its buttons in that order, `PATTERNS_PER_PAGE` to a page (`design/src/limits.ts`).

| Field | Meaning |
| --- | --- |
| `id` | Stable id. A day names its shift by this id. |
| `name` | Shown on buttons, in lists and under marks. |
| `emoji`, `symbol`, `icon`, `color` | The mark, in each of the three looks, and its color slot. |
| `time` | Standard start and end (`HH:MM`). None means all-day. An end at or before the start runs past midnight. |
| `countsAsOff` | Counted among the month's days off and marked as one. |
| `nextDay` | Another pattern entered on the following day too, like 明け after 夜勤 or 非番 after 当番. Optional. |

The ready-made patterns, the marks offered first in each look and the words that suggest a mark from a name are shared data in `design/src/patterns.ts`, which `mise run gen` writes out for the native apps (`ReadyPatterns`).

There is no fixed catalogue of pattern kinds: whether a day is off, and what follows it, come only from these fields. The ready-made patterns (日勤, 夜勤, 明け, …) are templates copied into the person's list; パターンを追加 offers those not in it yet as the setup questions do (勤務や休みを選んでください, below): chips under the same headings (`readyPatternSections`), several picked and added at once with 追加, in the chips' order, at the list's end, a pattern bringing its next day (夜勤 its 明け, 当番 its 非番) only when that is there or added with it (`spec/vectors/patterns.json`, readyCopies); 自分で作る is after them. A person keeps at most `syncLimits.patterns` patterns, archived ones included, as the server takes no longer an order of them (`spec/vectors/fits.json`, patternOrder): at that many, パターンを追加 is off with シフトパターンは{n}個までです under it, and 追加 stays off, saying the same, while the patterns picked would go past it.

A person's patterns sync between their devices as whole values, each last-writer-wins, and their order as one more (spec/sync-protocol.md, On the wire; `pochical.v1.Pattern`).

## A new pattern's mark

- A pattern made from scratch starts with its mark guessed from its name as it is typed: the first of `lookHints` with a word anywhere in the name gives its emoji and icon, else ⭐️ and the letter icon, and its letter is the name's first character (`spec/vectors/patterns.json`, guessLook). A mark picked by hand, in any look, is never guessed again, and renaming a saved pattern never changes its mark.
- Its color is set once, as it is made: the first palette slot no pattern of the person's uses, else their count of patterns modulo the palette's slots (`spec/vectors/patterns.json`, nextColor). The name never changes it.

## The next day

Entering a pattern with a `nextDay` also enters that pattern on the following day, replacing what was there but keeping that day's note and people. Selection then moves on two days. Selection never moves past the page's last day, the month's or, with a シフトの期間, the period's (spec/calendar.md, The shift period): entering stays there until 完了, even when the next day it filled is the first of the page after (`spec/vectors/entering.json`, enter).

It goes **one day only**. The following day's own `nextDay` is never followed, so patterns that name each other (夜勤 → 明け, 明け → 夜勤) are allowed and each entry still fills exactly one extra day. Implementations must not chain.

Any pattern may name any other pattern except itself. Clearing a day does not clear the day after it (`spec/vectors/entering.json`, enter).

## A day's memo

A memo is about the day, not its shift: 歯医者 or 旅行 still holds when the shift goes. Entering, picking or clearing a shift, deleting its pattern, and an order taking a day back all leave the day's memo as it is; only editing the memo changes it, and an empty memo clears it (`spec/vectors/own-days.json`, edited). The day's people and its own hours belong to the shift and go with it.

So a day may hold a memo and no shift. It is blank wherever blanks count (What a blank day means), and its memo still shows on the calendar (spec/calendar.md).

## What a blank day means

A blank day is one that shows no shift: nothing entered, cleared (`dayRules.noShift`), a memo alone, or a pattern deleted (spec/sync-protocol.md, Deleted values). What it means is the calendar's (spec/sync-protocol.md, Calendars, `Calendar.blanks`), one of three, so a part-timer and a calendar of plans need no rules of their own (#1353):

| `blanks` | For | A blank day |
| --- | --- | --- |
| 未入力 (`BLANKS_UNSPECIFIED`, the default) | shifts entered every day, as a full-time roster's | is not entered yet: counted as 未入力, never as a day off, and 完了 asks about it (Blanks when entering ends) |
| 休み (`BLANKS_OFF`) | shifts entered only on the days at work, as a part-timer's | inside what the person has entered is a day off; outside it, not entered yet. Nothing is asked |
| 何もない (`BLANKS_NONE`) | plans, such as 推し活 | is a day with nothing on it. No day of the calendar is a day off, a pattern that counts as off neither; what is counted is its plans. Nothing is asked |

- **What the person has entered** runs from the first day of the calendar that shows a shift, its own or its order's, to the last; with a repeating order that goes on repeating at the end of its timeline, it has no end (`spec/vectors/blanks.json`, stretch). Under 休み a blank day inside it is off, in the past or ahead alike, whatever today is, and one before its first day or after its last is not entered, as it would be under 未入力: the month after the last day entered is not out yet, and the months before the first are from before the person started. So entering a later day makes the blank days up to it days off, as the blank days 完了 asks about are those before the last day entered. Only today's calendar and its values decide it; nothing is written to the days.
- **Counting.** 今月のお休み (spec/calendar.md, The month) counts the page's days whose pattern counts as off and, under 休み, its blank days off; 次の休み and the widgets that count or show days off take a blank day off as a day off (spec/widgets.md). Under 何もない the month counts its plans, 今月の予定, the days that show a shift, in place of days off, and 次の休み finds none (`spec/vectors/blanks.json`, summary and nextOff).
- **Drawing.** A blank day off is drawn blank, as any blank day is, never tinted as a day off's pattern may be: it has no pattern to draw. It is told from a day not entered only where words or a mark say what a day is (spec/calendar.md, Days left blank; spec/widgets.md, これから).
- **What has no shift.** A blank day off has no shift, so it is reminded of nothing (spec/calendar.md, Reminders) and puts no event in the device's calendar.
- **Which calendar.** What a blank day means is each calendar's own (spec/sync-protocol.md, Calendars), and every reader of the person's days reads it with the calendar it reads: the calendar shown (今月のお休み, 次の休み in its summary, entering), each widget its own (spec/widgets.md), and the reminders and 自動で反映 each calendar they are on for (spec/calendar.md).
- **Groups** read a member's blank days by what their calendar's mean, as the member's own screens do: a group is shown each calendar's value with its days (spec/sync-protocol.md, Calendars), and works out its stretch from the days, patterns and orders it holds of them, by the same rule and the same code as the person's own. So a member's blank day off counts as a day off in みんな休み and 次のみんな休み and is waited on by nothing, one outside their stretch is not entered, and a member whose calendar is one of plans is left out (Days everyone is off). The group's screens name a member's blank day as the member's own calendar does (spec/calendar.md, Days left blank).
- 休み and 未入力 are picked in the calendar's settings, カレンダーの設定's 休みの日は入れない, and 休み also from 完了's question (spec/calendar.md, Days left blank); 何もない is a calendar of plans', chosen as such a calendar is made (予定, spec/calendar.md, Calendars).

## Blanks when entering ends

Many people leave days off blank, moving on with 翌日へ. Rather than stop them while entering, 完了 asks once about the blank days of the page (the month, or a シフトの期間's period) before its last entered day, and fills them with a day off in one tap. Blanks after the last entered day are left alone: those are more likely not decided yet (`spec/vectors/entering.json`, gaps). It asks only while the calendar's blank days are 未入力: under 休み they are days off already, and under 何もない they are nothing to fill (`spec/vectors/blanks.json`, gaps). Someone with no pattern that counts as off leaves days off blank on purpose, so nothing is asked of them. Showing them blank can be chosen there, for those who keep days off blank for the look; the sheet says the look changes back in 休みの見せ方 (設定 > スタイル), as a blank day off is otherwise hard to tell from one not entered (spec/calendar.md, ポチポチ入力). For those who leave every day off blank, a part-timer above all, it also offers 入れていない日はいつも休み（次から聞かない）, which sets the calendar's blank days to 休み: it fills nothing, and the days asked about are off at once, as they lie before the last entered day.

## A pattern's page

パターンを編集 and パターンを追加 have no section titles. At the top is the pattern's mark alone, as it is being changed, with 印と色を変える under it in the accent, drawn as a group's アイコン and a face's 写真を編集 head their pages: the same header, the mark on the frame a group's mark stands on. The name and time are in the rows below, so the top does not say them again. The mark and its words open 印と色, one button to VoiceOver that names the mark. Below come 名前, 時間なし and the time; then 休みとして数える and 翌日のパターン; then, on a saved pattern's page, 入力に出す with its footer (Patterns no longer used); and このパターンを削除 last, alone. 追加 and 保存 stay off until the pattern is one the server takes (`spec/vectors/patterns.json`, fits), and the apps check the same where the pattern is written, so a pattern saved never goes back on the next sync with the page's other changes.

## Picking a mark's icon

Beyond the icons offered first, ほかのアイコンを選ぶ shows every icon a mark can take, sorted into kinds, each drawn as the mark would be with the one picked edged. A search keeps the icons whose name or words hold every word typed (`design/src/mark-icon-names.ts`), width, case and katakana folded, so ケア, けあ and ｹｱ find the same (`spec/vectors/patterns.json`, iconSearch). An icon picked from there leads the offered ones while it is the mark's.

## Patterns no longer used

A pattern can be archived (`archived`): no longer used, it keeps every mark it puts on days, of their own or from an order, but is offered nowhere a pattern is picked: ポチポチ入力's keys and a day's, an order's keys, the days off the blank days' sheet and 祝日は休みにする fill with, and the reminders' patterns. The month's 内訳 still counts its days. シフトパターン lists it under 使わなくなったパターン, below the patterns in use and 並び替え's reach, with a note that its key is gone and its days keep it. Its page has 入力に出す, a switch in a section of its own, on while it is in use and saved with 保存 like the page's other values: a state undone as easily is a switch on iOS and Android, not an action; the footer says that off takes its key away and its days keep it. A new pattern's page has no such switch, as it is in use. Changing jobs archives the old patterns kept for their days (Changing jobs). Like deleting, archiving waits while a repeating order in use or to come has it (`spec/vectors/patterns.json`, refused), a rule the apps keep where the pattern is written, so a save or a delete it refuses says to change the order in 繰り返し first. The page shows the same rule, read live as the orders change: 入力に出す cannot be turned off, though one turned off before saving can be turned back on, and このパターンを削除 goes, the switch's footer saying once that neither can be done until the order changes. One archived already may still be turned back on, and its page says in place of このパターンを削除 that it cannot be deleted until then.

## Deleting a pattern

- It goes from the list, and nothing that names it is rewritten: the days that have it, of their own or from a repeating order, keep its id and show empty, counting as blank; their memos and people stay. The person is told how many days before confirming, and that turning 入力に出す off keeps them (spec/sync-protocol.md, Deleted values; `spec/vectors/patterns.json`, deleted).
- Other patterns that named it as `nextDay` keep the id and fill nothing on the next day.
- A pattern in a repeating order in use or to come cannot be deleted; that order has to change first. One only in periods over can, those days then showing empty as any of its days.

## Repeating orders

A person may follow a repeating order: a sequence of their patterns laid over the days, without end.

- An order has a `start`, the first day it applies, and an `anchor`, a day that falls on its first shift (the start unless set). Each day takes the sequence's shift counted in whole days from the anchor, backwards too (`spec/vectors/repeat.json`, schedule).
- Orders make a timeline of periods that never overlap: a day follows the latest order that starts on or before it, so each runs from its start to the day before the next one's. 設定's 繰り返し puts an order in on its day among the others, in place of one that started that day, the periods around it kept; moves an order's start, never onto or past the start of the one before or after it; and takes one out, the one before running on to the next (`spec/vectors/repeat.json`, put and removed). A new job's order starts on its day and the orders that started on or after it give way to it entirely (added). An order with an empty sequence ends repeating: from its start until the next order, days are entered by hand, as a roster.
- Days are not written out. A day's shift is worked out from its order whenever it is shown; only what the person changes on a day is kept. A day the person entered, or cleared, wins over its order; a day showing its order's own shift keeps none of its own (`spec/vectors/own-days.json`, edited).
- A new job's order clears the days' own pattern and times from its start, so the new job shows there; memos and people stay (`spec/vectors/own-days.json`, givenToOrder). 繰り返し's changes clear nothing: a day the person entered was entered on purpose, a swap or a day off, and stays over whatever order comes to lie under it.
- Everything that reads days reads them this way, the day's own value, else its order's: the month, counting days off, 次の休み, widgets, reminders and a group's tables.

Whether shifts repeat is all that tells ways of working apart: someone whose shifts repeat still changes a day with ポチポチ入力, as a day's own value wins over its order. So the apps never ask how shifts are decided, only whether they repeat (シフトに繰り返しはありますか？, はじめの設定 and 新しい仕事にする), and 設定 has no work style, only 繰り返し: 繰り返しを設定する with no order; with any, ＋ 新しい繰り返しを追加 and 繰り返しをやめる (an order with an empty sequence), each from a day the person picks, over the periods as cards, newest first, under これから, 今の繰り返し and これまで. Each card, a period over or not, opens the period: its order (カレンダーで直す, typed again keeping its start), 始まる日, 祝日は休みにする, and この期間を削除, asked first. 新しい仕事にする, which chooses the patterns again with the repeat, is under シフトパターン, below the list.

A timeline holds at most `syncLimits.orders` orders (`spec/vectors/fits.json`, repeatOrders). With that many, 新しい繰り返しを追加, 繰り返しをやめる and 新しい仕事にする, which each put in one more, are off, with 繰り返しの期間は{n}個までです under them, until a period is taken out; the apps refuse a timeline past it where it is written, a new job's patterns with it, so nothing is kept.

### Typing an order

An order is typed on a month, as ポチポチ入力 enters days (settings' 新しい繰り返し and 繰り返しを直す, and the order of はじめの設定 and 新しい仕事にする alike). The month fills the screen as 1人ずつ's does, swiped a month at a time with room for six weeks, so the tray at its foot stays put. The tray is ポチポチ入力's, its 消す and 翌日へ too, the pages' dots in the middle of both, with no date over the keys: the framed day shows where typing goes, and the room is the month's; the order's first day and length go under the page's title. Beside the month's name, where 1人ずつ offers 今月, 1日目へ shows while the month of the order's 1st day is out of sight and brings it back: the month that matters is the order's, not today's. The page's 完了 saves it, asking first in a sheet where days already there change (settings and 新しい仕事にする, not a first run); settings' sheet asks 祝日は休みにする there too (Holidays).

- The day pressed is the order's 1st day, its `anchor`. It is typed as ポチポチ入力 enters days: a key fills the framed day and the frame moves on, at most to the day after those typed, turning to that day's month when it is not in sight; 翌日へ moves the frame without typing; 消す takes the framed day out, those after it closing up, as an order has no blank days. On the day after those typed, there is nothing to take out or move past.
- An order is at most `syncLimits.sequence` days long, a year's rotation (`spec/vectors/fits.json`, rotation). Typed that long, on the day after those typed the keys are off, with 並びは{n}日までです over them; a day typed, framed, still takes a key.
- The days typed show solid. After them, and before them back to the order's `start`, the order comes round with its marks faint, as the calendar will show it, 祝日は休みにする included. Days before the `start` show what they hold now, faded, as they stay.
- A day typed, pressed, takes the frame, as the day after them does. Any other day pressed moves the order to start there, what was typed kept; for a new order that day is also its `start`.
- A kind of work with an order of its own opens with it typed from the first day it could start, asking for a day of its first shift; pressing that day moves the order there.

## Holidays

An order with 祝日は休みにする on puts its `holidayShift` on the national holidays of its `holidayCountry` (`design/scripts/holidays.ts`) in place of the sequence's shift.

- `holidayCountry` is the device's holiday country when the order is made (spec/calendar.md, The month), so every device marks the same days whatever its language or region.
- It is asked as settings' 繰り返し saves an order, in 完了's sheet, and kept with the period, where the period's page changes it later. On, it records the pattern holidays take: one of the person's patterns with `countsAsOff`, picked among them as chips when there are more than one, the first in their order to begin with (`spec/vectors/repeat.json`, holidayShift). With none it is not asked, but while on, so it can always be turned off and not on again (`spec/vectors/repeat.json`, holidayChoice). Turning it off shows the sequence on holidays again.
- A pattern holidays take cannot be deleted while its period is in use or to come (Deleting a pattern); one that stops counting as off stays theirs until the setting is changed.
- Days the person changed keep their own value either way, so nothing they entered is overwritten.
- A new order starts with it on when it reads as office hours: a week (seven shifts) with a pattern counting as off on a Saturday or Sunday (`spec/vectors/repeat.json`, holidaysOffByDefault).

## The first run

A device that holds no pattern starts with はじめの設定 (/design's DesignOnboarding) rather than an empty calendar: on its first launch, and again after signing out or deleting the account, when it holds nothing of anyone (spec/sync-protocol.md). Once done, or once patterns arrive from an account signed in to, it is not asked again on that device, even if every pattern is deleted later. iOS keeps that in the device's defaults, asked again by signing out, deleting and starting afresh; Android keeps it in the database (`SyncState.firstRunDone`), cleared in the step that erases the user's data as the device lets go of them, so signing out, deleting and starting afresh ask it again however the app ends on the way; a switch to an account in use keeps it, as on iOS.

1. A welcome: the app icon's poodle, the app's name and what it is for, with はじめる and アカウントをお持ちの方はログイン. The name, like each question's heading after it, the empty グループ tab's, an invitation's group and a member's name on their profile, is a headline that stands out from the words around it: bold on iOS, and on Android Material 3 Expressive's emphasized type (headlineMediumEmphasized or headlineSmallEmphasized, Medium).
2. ログイン is for someone moving to a new phone. Signing in switches to the account's data as any sign-in does, without asking, as the device holds nothing; the account's patterns end the first run. An account with nothing in it yet goes on to the questions.
3. はじめる asks the questions 新しい仕事にする asks (below), as large cards (Android: Material's outlined cards): whether shifts repeat (繰り返しがある first, as the answer that sets up more), the kind of work, the patterns to use, and for a roster's work the period its shifts are handed out for (Changing jobs). A roster's work gives its patterns only; a weekly order starts on a Sunday; any other order is typed on the calendar from this month's 1st, covering every day, and 完了 asks nothing, as no day is there yet.
4. The kind of work's patterns become the person's, and its order repeats from the month before this one, or from its first day when that is earlier, so the days just past show it too.

An invitation opened meanwhile waits until the calendar shows, and is asked about there as at any other time.

## Changing jobs

The kinds of work はじめの設定 and 新しい仕事にする offer, their ready-made patterns and orders, are shared data in `design/src/patterns.ts` (`rosterTemplates`, `rotationTemplates`). Where an order is shown, its days are small tiles, seven a row; a kind of work without an order shows its patterns as ポチポチ入力's keys will. In 新しい仕事にする the answers are rows of one list, as the settings pages around them are; はじめの設定, with no list around it, shows them as large cards.

After the kind of work, both show every ready-made pattern as a chip under its heading (`readyPatternSections`: 交代勤務, 日中の仕事, 休み). A kind of work's own are picked already, so it asks for the rest (ほかにも使う勤務や休みはありますか？ / 選んだ働き方の分は、もう選んであります。…): one tap goes on, or the person adds what else their days hold (出張, 希望休…) and drops what they never have. 自分で作る starts from 休み alone, which nearly everyone has and which the month's days off and みんな休み count, and asks for them all (勤務や休みを選んでください / カレンダーに入れるものです。…). Picking a pattern with a next day picks that too, as 夜勤 brings its 明け and 当番 its 非番, which can still be dropped on its own (here and on パターンを追加). Those in the kind of work's order stay picked, as the order needs them (繰り返しに入っている勤務や休みは外せません。). The chosen ones, in the sections' order, become the new patterns and the keys an order is typed with; the button is 次へ when an order or the period is asked next, else はじめる on a first run and 完了 in settings.

A roster's work is handed out for a period, which is the calendar's page (spec/calendar.md, The shift period), so both then ask it: シフト表は、いつからいつまでの分が出ますか？ / カレンダーの1ページを、この期間にします。あとから設定の「カレンダー」で変えられます。, with 毎月1日から末日まで (月ごとに出る) first, as most people's shifts come by the month, ending the questions in one tap, and 月の途中から始まる (15日から翌月14日まで、など) going on to pick the day it starts on, 2日 to 28日 (15日 at first, the range it makes written under it: 15日〜翌月14日), with はじめる or 完了. Either answer sets the calendar's シフトの期間, the month for the first. On Android the day is picked from a list of the periods, each a radio button named by its range (15日〜翌月14日), as Material picks one of many, rather than iOS's wheel; カレンダーの設定's シフトの期間 is the same list in a dialog. An order's work is not asked: its days are known ahead whatever the period, and its people find the period in カレンダーの設定 should they want it. A calendar added for shifts (spec/calendar.md, Calendars) asks the same questions of itself, the period among them, as はじめの設定 does.

The new job's patterns replace the list, and its repeating order starts on the day of the switch. An old pattern still on a day before the switch, of its own or from an earlier order, stays, archived (Patterns no longer used), so those days keep their marks without its key; one the new job brings again, unchanged, is the new job's and in use. Those kept count toward `syncLimits.patterns` with the new job's (`spec/vectors/fits.json`, patternOrder): a new job past it keeps nothing, and its last step stays open, saying シフトパターンは{n}個までです / 前の日までに入っているパターンも残るので、数に入ります.

A new job's ready-made pattern can share an id with one the person already has. If theirs differs (they renamed it, changed its time or mark…) and is still on a day before the switch, theirs keeps the id and the new job's gets a fresh one; the new order and any `nextDay` links use the fresh id. Past days never change meaning because of a job change (`spec/vectors/patterns.json`, newJob).

## Days everyone is off

**Calendars in a group.** A group's tables hold the calendars its members show it (spec/sync-protocol.md, Calendars), one row or column each where each member had one before: 一覧, 週ごと, 1人ずつ's picker, the hub's seven days, a day's sheet and its reading aloud alike. A member's rows stand together in the members' order, their shifts first, said as the member alone, their face and name; any other calendar of theirs is said by its own name (シフト or 予定 for one with none) with its owner's face, and where a name has room for a second line or is read aloud, with its owner's name too (推し活、さくら) (`spec/vectors/calendars.json`, memberRows). So a group whose members show their shifts alone looks as it did before calendars. A row's blank days mean what its own calendar's do, so a day with no plan stays empty. A member who shows the group nothing has no row anywhere; メンバー in the group's settings says 見るだけ under their name, so the others know who sees them, and they chat and vote as anyone.

In a group, a day everyone is off (みんな休み) is one on which every member is off: their pattern counts as a day off, or the day is blank and their calendar's blank days are 休み, inside what they have entered (What a blank day means). A day someone has not entered never counts, a blank day outside their stretch among them. Only calendars of shifts are read, all of them a member shows: someone who shows two jobs is off when both are. One of plans (何もない) is left out: its days neither make one nor stop one, and nothing is waited on for it, so a member who shows no calendar of shifts is not waited on either; a group in which fewer than two members show one has no みんな休み, as one person's days off are not shared ones. A month's count also says whether more may yet come: when no one who has entered a day works but someone has not entered it, the group's screens say 未入力の日あり rather than that there are none (`spec/vectors/together.json`).

The groups run down the グループ tab's side as a rail, as the messaging apps' server rails do, beside the open group's hub: a band against the screen's edge as long as its groups and the ways to start or join one, rounded alike at its two other corners, standing in the middle of the height the screen has over the tab bar (on iOS from the navigation bar's top to the floating tab bar's, on Android from the top app bar's to Material's navigation bar, or to the screen's foot while the tabs are a rail). However many the groups, it keeps as far from that height's foot as the hub's first section (シフト) is from its top, and so never reaches up beside the group's heading, where on iOS the navigation bar takes every touch in its band (#1281); groups that outgrow that scroll within the band, fading out at its ends. It is the same on both platforms as /design's GroupRail. The group picked there is kept on the device, so the app opens on it again however it was closed, a force-quit included; the first group is open until one is picked, and again once the one picked is gone. The group's hub shows everyone's next seven days, from today, rather than the week from its start: what a group looks there for is days still to come, and seven always hold a weekend. Each column heads with its own weekday, in English three capitals (THU), as one letter could not tell Tuesday from Thursday when the columns do not start the week, and today, always the first, takes no accent, as in the widgets' これから (spec/widgets.md). Under it, 次のみんな休み looks on past the seven days, and says 未入力の日あり rather than なし when it finds none but days someone has not entered may yet be one. 月で見る keeps the weeks as the calendar has them, from the day the week starts on.

A group's day is read whole by a screen reader, as its row (一覧) or column (週ごと, the hub's seven days) is one element: the date as the calendar says it (spec/calendar.md, Screen readers), みんな休み when it is one, then every member's name with their shift, in the table's order, 未入力 for a day not entered and 早出, 残業 or 時間変更 after a shift whose hours moved: 「今日、11月12日(木)、しんご：日勤 早出、お母さん：未入力」. The hub's seven days are read one at a time rather than as one button; 月で見る beside their heading opens the month. In 1人ずつ a day both are off says 自分も休み as its value. A day's sheet names each member once, then the shift and its hours.
