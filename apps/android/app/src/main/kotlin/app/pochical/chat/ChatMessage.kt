package app.pochical.chat

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.material3.TextButton
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.sp
import app.pochical.kit.largeEmojiCount
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.zIndex
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.design.Chat
import app.pochical.design.Radius
import app.pochical.kit.ChatLine
import app.pochical.kit.GroupMember
import app.pochical.kit.inviteCode
import app.pochical.kit.inviteLink
import app.pochical.kit.GroupMemberRow
import app.pochical.kit.LineContent
import app.pochical.kit.LineReaction
import app.pochical.kit.OwnerCardPart
import app.pochical.kit.PhotoShelf
import app.pochical.kit.WaitingLine
import app.pochical.kit.ownerOf
import app.pochical.kit.textParts
import app.pochical.v1.LinkPreview
import java.time.LocalDate
import kotlin.math.abs
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// A message (spec/chat.md, In a message; Replies; Opening a message's menu): its bubble, the quote of
// the line it answers inside it, its writer's face and name over a run, its time, 編集済み, and what
// a finger and a screen reader do on it.

/** The face's size beside others' lines. */
internal val FACE = 32.dp

/** The room a bubble's tail reaches past its frame, kept beside every line of a run (`BubbleShape`). */
internal val TAIL = Radius.lg * BubbleShape.TAIL_REACH

/** The room kept on the side away from the writer, so a bubble never runs the screen's width. */
private val AWAY = 40.dp

/** A message as its row draws it. */
class MessageLook(
  /** Its key in the chat's list, the menu's line by it. */
  val key: String,
  val mine: Boolean,
  val content: LineContent,
  val startsRun: Boolean,
  /** Others' writer, by their face and name over a run. */
  val writer: GroupMemberRow?,
  val showsName: Boolean,
  /** Its time, null when left to the next line. */
  val time: String?,
  /** One of the member's lines on its way, its clock or ! by it. */
  val waiting: WaitingLine?,
  /** The line's seq, null for one on its way. */
  val seq: Long?,
  /** How a drag across answers it; null when it is not answered. */
  val swipe: ReplySwipe?,
  /** What a screen reader reads of it. */
  val said: String,
  /** What it shows besides its words, each drawn from here and offering its actions from here (`LinePart`). */
  val parts: List<LinePart> = emptyList(),
  /** Pinned for everyone: a small pin by its time. */
  val pinned: Boolean = false,
) {
  val quote: LineQuote?
    get() = parts.firstNotNullOfOrNull { (it as? QuotePart)?.quote }

  private val reacted: ReactionsPart?
    get() = parts.firstNotNullOfOrNull { it as? ReactionsPart }

  /** Its reactions; none for a line on its way, which takes none yet. */
  val reactions: List<LineReaction>
    get() = reacted?.reactions.orEmpty()

  /** A chat of two: who chose a reaction needs no face. */
  val counted: Boolean
    get() = reacted?.counted == true

  /** Its first link's page. */
  val page: LinkPreview?
    get() = parts.firstNotNullOfOrNull { (it as? PagePart)?.preview }

  /** The code of its first link, when that is one of Pochical's invitations, whose card takes the page's place. */
  val invitation: String?
    get() = parts.firstNotNullOfOrNull { (it as? InvitePart)?.code }

  /** The days it puts to the vote. */
  val poll: PollLook?
    get() = parts.firstNotNullOfOrNull { (it as? PollPart)?.look }
}

/** A line gone to, lit once there: [time] tells one going to the same line again. */
data class Lit(val seq: Long, val time: Long)

/** What the chat's messages do, the same for each. */
class MessageHandlers(
  val menu: LineMenuState,
  /** Its menu's items, as its long press opens them. */
  val items: (MessageLook) -> List<LineMenuItem>,
  val reply: (Long) -> Unit,
  val jump: (Long) -> Unit,
  val nameOf: (String) -> String,
  val notKept: () -> Unit,
  val reducedMotion: Boolean,
  /** The line lit as it is gone to, each time it is. */
  val lit: Lit?,
  /** [lit] has shone, so the line is not lit again as it is drawn again (scrolled back to, lifted for its menu). */
  val litShown: (Lit) -> Unit,
  /** Whether a screen reader reads the screen: each line is then focusable, for [readFrom]. */
  val reading: Boolean = false,
  /** The line gone to (a jump, ↓ to ここから新着), each time it is, until a screen reader has been put on it. */
  val readFrom: Lit? = null,
  /** [readFrom] has taken the focus, so it is not taken again as the line is drawn again. */
  val readOn: (Lit) -> Unit = {},
  val me: String?,
  val writers: Map<String, GroupMemberRow>,
  /** The member's reaction on a line put on or taken back. */
  val react: (seq: Long, emoji: String, on: Boolean) -> Unit,
  /** + in the reactions' bar: any other emoji, from the system's picker. */
  val moreReactions: (seq: Long) -> Unit,
  /** A long press on a pill: everyone who chose it. */
  val choosers: (LineReaction) -> Unit,
  /** The member's own reaction just put on, spraying from its pill. */
  val spray: Spray?,
  /** A link opened in the system's browser sheet. */
  val openLink: (String) -> Unit,
  /** The days everyone in the group is off (みんな休み) from one day through another, by their shifts. */
  val together: @Composable (from: LocalDate, through: LocalDate) -> Set<LocalDate>,
  /** 行ける on a poll's day, or taken back. */
  val vote: (seq: Long, day: String, on: Boolean) -> Unit,
  /** 日にちを決める or 決め直す: the sheet a poll is settled with. */
  val decide: (seq: Long) -> Unit,
  /** What a calendar's change of owner waiting offers the reader, pressed (spec/chat.md, Changing a calendar's owner). */
  val owner: (seq: Long, part: OwnerCardPart) -> Unit = { _, _ -> },
  /** Who can come on a poll's day, by name. */
  val voters: (day: LocalDate, people: List<String>) -> Unit,
  /** The chat's group, whose photos its lines show. */
  val groupId: String,
  /** What the server said of an invitation's group, asked as its card shows. */
  val invite: @Composable (code: String) -> InviteAnswer? = { null },
  /** シフト表で見る: the group's shifts, from a line's first shared day. */
  val openShifts: (LocalDate) -> Unit = {},
  /** シフト表で見る under a member's shifts changed: the month of whose they are in 1人ずつ, the days it names dotted. */
  val openShiftChanges: (ownerId: String, shifts: LineContent.Shifts) -> Unit = { _, _ -> },
  /** Whose shifts a card of days shows, over every day the chat's lines share: everyone in the group, or the two of a one-to-one chat. */
  val dayMembers: List<GroupMember> = emptyList(),
  /** 送信をやめる: the member's line of photos or sticker [opId] stops going up, not sent. */
  val stopSending: (opId: String) -> Unit,
  /** A line's photo, by its place in the line, opened large. */
  val openPhoto: (seq: Long, index: Int) -> Unit,
  /** A photo of the member's line still on its way, opened large alone. */
  val openOwnPhoto: (line: WaitingLine, index: Int) -> Unit,
  /** A writer's face tapped: their profile; null where faces open none. */
  val openProfile: ((GroupMemberRow) -> Unit)? = null,
  /** Whether a line shows folded to ブロック中のメンバーのメッセージ, its writer blocked, until shown this once. */
  val folded: (ChatLine) -> Boolean = { false },
  /** 表示 on a folded line: shown this once, while the chat is open. */
  val showFolded: (seq: Long) -> Unit = {},
  /** The lines opened past `chatRules.foldLines` (続きを読む), by key, opened while the chat is open. */
  val unfolded: Set<String> = emptySet(),
  /** The line 続きを読む is opening now, which keeps its top rather than moving to its new height. */
  val opening: String? = null,
  /** 続きを読む on the line [key]. */
  val unfold: (key: String) -> Unit = {},
  /** A link's own menu, as a long press on it opens it: リンクを開く and リンクをコピー. */
  val linkItems: (url: String) -> List<LineMenuItem> = { emptyList() },
  /** The key of the day's title the floating day takes over, not drawn under it, read where it is drawn. */
  val takenTitle: () -> String? = { null },
) {
  /** [member] when their profile opens from the chat (their face, their mention): not the reader's, nor a deleted account's, and only where profiles open. */
  fun profileOf(member: GroupMemberRow?): GroupMemberRow? = member?.takeIf { openProfile != null && it.userId != me && !it.deleted }
}

/**
 * A message: others' on the start with their face and name over a run, one's own on the end. Its
 * time sits beside it, keeping its room when left to the next line, 編集済み over it, and a line on
 * its way shows its clock there, or a red ! once not sent. While its menu is open the bubble is
 * lifted over the chat and its place here stands empty.
 */
@Composable
fun Message(look: MessageLook, handlers: MessageHandlers, modifier: Modifier = Modifier) {
  val colors = LocalThemeColors.current
  val drag = remember { LineDrag() }
  var coordinates by remember { mutableStateOf<LayoutCoordinates?>(null) }
  val menu = handlers.menu
  val haptics = LocalHapticFeedback.current
  val swipeWidth = with(LocalDensity.current) { Chat.replySwipe.dp.toPx() }
  val lifted = menu.open?.key == look.key
  // Where the words' links are, for a long press on one to open the link's menu instead.
  val links = remember { LinkHits() }
  // Its reactions and menu; at [pressed] in the window, on a link, the link's own menu where the line's goes.
  val openMenu = { pressed: Offset? ->
    coordinates?.let { at ->
      val url = pressed?.let(links::urlAt)
      val seq = look.seq
      val bar =
        seq?.takeIf { url == null }?.let {
          val chosen = look.reactions.filter { handlers.me in it.userIds }.map { it.emoji }.toSet()
          ReactionBar(chosen, onReact = { emoji -> handlers.react(seq, emoji, emoji !in chosen) }, onMore = { handlers.moreReactions(seq) })
        }
      val items = if (url != null) handlers.linkItems(url) else handlers.items(look)
      menu.open(MenuLine(look.key, look.mine, look.waiting != null, items, bar) { LineBody(look, handlers, live = false, onQuote = {}) }, at.unclipped(), drag.give.value, takesFocus = pressed == null)
    }
  }
  val gestures =
    LineGestureHandler(
      onLongPress = { at -> openMenu(at) },
      onSlide = { at -> menu.slide(at, haptics) },
      onLift = { at, slid -> menu.lift(at, slid) },
      onReply = { look.seq?.let(handlers.reply) },
    )
  val items = handlers.items(look)
  // Its menu's items, 返信 first, then what each of its parts offers (spec/chat.md, Screen readers).
  val partLine = PartLine(look.seq, handlers, openMenu = { openMenu(null) }, writerId = look.writer?.userId)
  // The writer's profile, which a tap on their face opens.
  val profiled = handlers.profileOf(look.writer)
  val openProfile = handlers.openProfile
  val profile =
    if (profiled != null && openProfile != null) {
      CustomAccessibilityAction(stringResource(R.string.chat_writer_profile, profiled.shownName())) { openProfile(profiled); true }
    } else {
      null
    }
  // シフト表で見る comes last, after the writer's profile (spec/chat.md, Screen readers).
  val (shifts, parts) = look.parts.partition { it is DaysPart || it is ShiftsPart }
  val actions =
    (items.map { item -> CustomAccessibilityAction(item.label) { item.run(); true } } +
        parts.flatMap { it.actions(partLine) } +
        listOfNotNull(profile) +
        shifts.flatMap { it.actions(partLine) })

      // Android holds at most this many on one element; past them, the latest parts' go.
      .take(MOST_ACTIONS)
  // Activating a sent line of photos opens its first large; any other line opens its menu, as the long press does.
  val photoSeq = look.seq?.takeIf { look.content is LineContent.Photos }
  val menuLabel = stringResource(if (photoSeq != null) R.string.chat_photo_open else R.string.chat_menu)
  val activate = { if (photoSeq != null) handlers.openPhoto(photoSeq, 0) else openMenu(null) }
  // Gone to, a screen reader reads on from it (spec/chat.md, Screen readers): the focus put on the
  // line once, which a screen reader's follows: focusable, not a bare focus target, so the line's
  // node says it is focused and Compose tells TalkBack (TYPE_VIEW_FOCUSED), which it hears of no
  // other way.
  val focus = remember { FocusRequester() }
  val readHere = handlers.readFrom?.takeIf { look.seq != null && it.seq == look.seq }
  LaunchedEffect(readHere) {
    if (readHere != null) {
      focus.requestFocus()
      handlers.readOn(readHere)
    }
  }
  // With a keyboard a line is gone to by Tab and the arrows too, drawn with Material's focus layer,
  // and Enter activates it; its menu closed, the focus comes back to it unless what was picked took
  // it (spec/chat.md, A keyboard and a mouse). Focusable whatever the input, so the Tab that turns a
  // touch screen to keys reaches the lines too; a touch never focuses one.
  val keyboard = LocalInputModeManager.current.inputMode == InputMode.Keyboard
  val interactions = remember { MutableInteractionSource() }
  var keyed by remember { mutableStateOf(false) }
  LaunchedEffect(lifted) {
    if (!lifted && keyed) {
      keyed = false
      if (menu.focusReturns) focus.requestFocus()
    }
  }
  Box(
    modifier
      .focusRequester(focus)
      .onKeyEvent { event ->
        if (event.key !in ACTIVATING_KEYS) return@onKeyEvent false
        if (event.type == KeyEventType.KeyUp) {
          keyed = photoSeq == null
          activate()
        }
        true
      }
      .focusable(interactionSource = interactions)
      // Drawn for a keyboard's focus; a screen reader draws its own.
      .then(if (keyboard) Modifier.indication(interactions, ripple()) else Modifier)
      .zIndex(if (handlers.spray?.seq == look.seq && look.seq != null) 1f else 0f)
      .fillMaxWidth()
      .padding(top = (if (look.startsRun) Chat.runGap else Chat.lineGap).dp)
      .then(
        // A poll's days and 行ける, and shared days, are gone through one by one after its line
        // (spec/chat.md, Screen readers); any other line is one element.
        if (look.poll != null || look.content is LineContent.Days) Modifier.semantics { lineSemantics(look.said, actions, menuLabel) { activate() } }
        else Modifier.clearAndSetSemantics { lineSemantics(look.said, actions, menuLabel) { activate() } }
      )
  ) {
    // The reply arrow, in the room the line leaves as it is dragged.
    val pulled = (abs(drag.offset.value) / swipeWidth).coerceIn(0f, 1f)
    if (pulled > 0f) {
      Icon(
        painterResource(R.drawable.ic_reply),
        contentDescription = null,
        Modifier.align(if (look.mine) Alignment.CenterEnd else Alignment.CenterStart)
          .padding(horizontal = 12.dp)
          .size(24.dp)
          .graphicsLayer {
            alpha = pulled
            scaleX = pulled
            scaleY = pulled
          },
        tint = colors.textSecondary,
      )
    }
    Row(
      Modifier.fillMaxWidth().graphicsLayer { translationX = drag.offset.value },
      horizontalArrangement = if (look.mine) Arrangement.End else Arrangement.Start,
    ) {
      if (!look.mine) {
        val writer = look.writer?.takeIf { look.startsRun }
        // A tap on the face opens their profile (spec/chat.md, The chat's page).
        val profile = handlers.openProfile?.takeIf { handlers.profileOf(writer) != null }
        Box(Modifier.size(FACE).clip(CircleShape).then(if (profile != null && writer != null) Modifier.clickable { profile(writer) } else Modifier).clearAndSetSemantics {}) {
          if (writer != null) Face(writer.userId, writer.shownName(), writer.photoId, PhotoShelf.place(writer.groupId), FACE)
        }
        Spacer(Modifier.width(TAIL))
      } else {
        Spacer(Modifier.width(AWAY))
      }
      Column(Modifier.weight(1f, fill = false), horizontalAlignment = if (look.mine) Alignment.End else Alignment.Start) {
        val writer = look.writer
        if (!look.mine && look.startsRun && look.showsName && writer != null) {
          Text(
            writer.shownName(),
            Modifier.padding(start = 4.dp, bottom = 2.dp).clearAndSetSemantics {},
            style = MaterialTheme.typography.labelMedium,
            color = colors.textSecondary,
          )
        }
        Row(verticalAlignment = Alignment.Bottom) {
          val edited = (look.content as? LineContent.Words)?.edited == true
          if (look.mine) TimeRoom(look.time, look.waiting, edited, look.pinned, items, Modifier.padding(end = 4.dp).clearAndSetSemantics {})
          Box(
            Modifier.weight(1f, fill = false)
              .onGloballyPositioned { at ->
                coordinates = at
                if (lifted) menu.bounds = at.unclipped()
              }
              .alpha(if (lifted) 0f else 1f)
              .lineGestures(gestures.takeIf { look.seq != null || look.waiting != null }, look.swipe, drag, { coordinates }, handlers.reducedMotion)
              // The give under the finger, inside where the bubble is measured, so the menu lifts it from its own size.
              .graphicsLayer {
                scaleX = drag.give.value
                scaleY = drag.give.value
              }
          ) {
            LineBody(look, handlers, onQuote = { look.quote?.let { handlers.jump(it.seq) } }, links = links)
          }
          if (!look.mine) TimeRoom(look.time, null, edited, look.pinned, items, Modifier.padding(start = 4.dp).clearAndSetSemantics {})
        }
        // All the days, with everyone's shifts round them.
        val firstShared = (look.content as? LineContent.Days)?.days?.firstOrNull()
        if (firstShared != null && look.seq != null) {
          TextButton(onClick = { handlers.openShifts(LocalDate.parse(firstShared)) }, Modifier.clearAndSetSemantics {}) {
            Text(stringResource(R.string.chat_see_shifts), style = MaterialTheme.typography.labelMedium)
          }
        }
        // The month of whose shifts they are, the days the line names dotted (spec/chat.md, Shifts changed).
        val changed = look.content as? LineContent.Shifts
        val changer = if (look.mine) handlers.me else look.writer?.userId
        if (changed != null && look.seq != null && changer != null) {
          TextButton(onClick = { handlers.openShiftChanges(changed.change.ownerOf(changer), changed) }, Modifier.clearAndSetSemantics {}) {
            Text(stringResource(R.string.chat_see_shifts), style = MaterialTheme.typography.labelMedium)
          }
        }
        if (look.waiting?.failed == true) {
          Text(stringResource(R.string.chat_not_sent), style = MaterialTheme.typography.labelSmall, color = colors.dangerDefault)
        }
        val seq = look.seq
        // There from the line's first drawing, so its first reaction coming pops in too.
        if (seq != null) {
          ReactionRow(
            look.reactions,
            handlers.me,
            handlers.writers,
            look.counted,
            spray = handlers.spray?.takeIf { it.seq == seq },
            reducedMotion = handlers.reducedMotion,
            mine = look.mine,
            onToggle = { emoji, on -> handlers.react(seq, emoji, on) },
            onChoosers = handlers.choosers,
          )
        }
      }
      if (look.mine) Spacer(Modifier.width(TAIL)) else Spacer(Modifier.width(AWAY))
    }
  }
}

/** What the line is drawn as: a poll's card, or a bubble; [live] false for the copy lifted over the menu, on which nothing acts. */
@Composable
private fun LineBody(look: MessageLook, handlers: MessageHandlers, live: Boolean = true, onQuote: () -> Unit, links: LinkHits? = null) {
  val poll = look.poll
  val photos = look.content as? LineContent.Photos
  val sticker = look.content as? LineContent.Sticker
  val shared = look.content as? LineContent.Days
  val shifts = look.content as? LineContent.Shifts
  val words = look.content as? LineContent.Words
  val emoji = remember(words?.text) { words?.let { largeEmojiCount(it.text) } ?: 0 }
  when {
    poll != null -> PollCard(poll, handlers, look.seq.takeIf { live }, live)
    shared != null -> SharedDaysBody(shared, look, handlers)
    shifts != null -> ShiftsBody(shifts, look, handlers)
    photos != null -> PhotoBody(look, photos, handlers, live, onQuote)
    sticker != null -> StickerBody(look, sticker, handlers, live, onQuote)
    look.content == LineContent.Unknown -> StandIn(look, handlers, onQuote)
    // Nothing but a few emoji, large and without a bubble; a reply keeps its bubble for its quote.
    words != null && look.quote == null && emoji > 0 -> LargeEmoji(words.text, alone = emoji == 1, look, handlers)
    else -> Bubble(look, handlers, onQuote, live, links)
  }
}

/**
 * What a line of a kind the app does not know says in its place (spec/chat.md, What a line is): not
 * in a bubble, as these are not its writer's words, but small in the outline a folded line has, the
 * line it answers over them all the same.
 */
@Composable
private fun StandIn(look: MessageLook, handlers: MessageHandlers, onQuote: () -> Unit) {
  val colors = LocalThemeColors.current
  Column(
    Modifier.standInOutline(colors.borderStrong)
      .litWhenGoneTo(handlers.lit?.takeIf { it.seq == look.seq }, StandInShape, handlers.reducedMotion, handlers.litShown)
      .padding(vertical = 8.dp)
      .width(IntrinsicSize.Max)
  ) {
    look.quote?.let { BubbleQuote(it, handlers.groupId, colors.textPrimary, inset = 12.dp, onOpen = onQuote) }
    Text(
      lineWords(look.content, handlers.nameOf),
      Modifier.padding(horizontal = 12.dp),
      style = MaterialTheme.typography.bodySmall,
      color = colors.textTertiary,
    )
  }
}

/**
 * A message of nothing but 1 to `chatRules.largeEmojiMax` emoji (spec/chat.md, Large emoji): drawn
 * at `chatRules.largeEmojiSize` sp, growing with the reader's text size, without a bubble; one
 * [alone] shrunk to fit a sticker's box, as large as a sticker. Lit in its own rounded ground as it
 * is gone to, as a card is.
 */
@Composable
private fun LargeEmoji(text: String, alone: Boolean, look: MessageLook, handlers: MessageHandlers) {
  val modifier =
    Modifier.alpha(if (look.waiting != null && !look.waiting.failed) WAITING_ALPHA else 1f)
      .litWhenGoneTo(handlers.lit?.takeIf { it.seq == look.seq && look.seq != null }, RoundedCornerShape(Radius.lg), handlers.reducedMotion, handlers.litShown)
  if (alone) {
    Box(modifier.size(Chat.stickerSize.dp), contentAlignment = Alignment.Center) {
      // Its line as tall for its size as the few's, so the size picked fits the box both ways.
      Text(text, maxLines = 1, lineHeight = 1.2.em, autoSize = TextAutoSize.StepBased(maxFontSize = Chat.stickerSize.sp))
    }
  } else {
    Text(text, modifier.padding(horizontal = 4.dp), fontSize = Chat.largeEmojiSize.sp, lineHeight = (Chat.largeEmojiSize * 1.2).sp)
  }
}

/**
 * A line of photos, with no bubble (spec/chat.md, Photos): one answering a line sits in a bubble
 * under its quote (`UnderQuote`), keeping its own corners and edge. [live] false for the copy lifted
 * over the menu, on which nothing acts.
 */
@Composable
private fun PhotoBody(look: MessageLook, photos: LineContent.Photos, handlers: MessageHandlers, live: Boolean, onQuote: () -> Unit) {
  val waiting = look.waiting
  UnderQuote(look, handlers, onQuote) {
    PhotoLine(
      photos.photos,
      handlers.groupId,
      waiting,
      onStop = waiting?.takeIf { live }?.let { { handlers.stopSending(it.opId) } },
      // One of the member's own still on its way opens alone; a sent one among the chat's.
      onOpen = if (!live) null else look.seq?.let { seq -> { index -> handlers.openPhoto(seq, index) } } ?: waiting?.let { { index -> handlers.openOwnPhoto(it, index) } },
    )
  }
}

/**
 * A sticker, with no bubble, edge or ground (spec/chat.md, Stickers): one answering a line sits in
 * a bubble under its quote, as a photo does. A tap opens nothing; [live] false for the copy lifted
 * over the menu, on which nothing acts.
 */
@Composable
private fun StickerBody(look: MessageLook, sticker: LineContent.Sticker, handlers: MessageHandlers, live: Boolean, onQuote: () -> Unit) {
  val waiting = look.waiting
  UnderQuote(look, handlers, onQuote) {
    StickerImage(
      sticker.sticker,
      handlers.groupId,
      waiting,
      onStop = waiting?.takeIf { live }?.let { { handlers.stopSending(it.opId) } },
      Modifier.size(stickerSize(sticker.sticker)),
    )
  }
}

/**
 * What is drawn with no bubble, photos or a sticker ([line]): alone, lit in its own rounded outline
 * as it is gone to; answering a line, in a bubble under its quote, a little in from its edge.
 */
@Composable
private fun UnderQuote(look: MessageLook, handlers: MessageHandlers, onQuote: () -> Unit, line: @Composable () -> Unit) {
  val quote = look.quote
  if (quote == null) {
    // Lit in its own rounded outline as it is gone to, as a bubble is.
    val shape = RoundedCornerShape(Radius.lg)
    return Box(Modifier.litWhenGoneTo(handlers.lit?.takeIf { it.seq == look.seq }, shape, handlers.reducedMotion, handlers.litShown)) { line() }
  }
  val colors = LocalThemeColors.current
  val shape = remember(look.mine, look.startsRun) { BubbleShape(look.mine, tail = look.startsRun) }
  val ink = if (look.mine) colors.accentOnFill else colors.textPrimary
  Column(
    Modifier.width(IntrinsicSize.Max)
      .background(if (look.mine) colors.accentFill else colors.fillTertiary, shape)
      .litWhenGoneTo(handlers.lit?.takeIf { it.seq == look.seq }, shape, handlers.reducedMotion, handlers.litShown)
      .padding(top = 8.dp, bottom = PHOTO_INSET, start = PHOTO_INSET, end = PHOTO_INSET)
  ) {
    BubbleQuote(quote, handlers.groupId, ink, inset = 12.dp - PHOTO_INSET, onOpen = onQuote)
    Spacer(Modifier.height(6.dp))
    line()
  }
}

/**
 * The bubble and what it holds: the quote of the line it answers over a thin rule, then its words,
 * mentions in the name's weight (in the accent in others'). Lit when the line is gone to: the accent
 * over it inside its outline, coming and going once over `chatRules.jumpFlashMs` with a band of
 * shine sweeping across, still with motion reduced.
 */
@Composable
fun Bubble(look: MessageLook, handlers: MessageHandlers, onQuote: () -> Unit, live: Boolean = true, links: LinkHits? = null) {
  val colors = LocalThemeColors.current
  val shape = remember(look.mine, look.startsRun) { BubbleShape(look.mine, tail = look.startsRun) }
  val ink = if (look.mine) colors.accentOnFill else colors.textPrimary
  val preview = look.page
  val invitation = look.invitation
  val wide = preview != null || invitation != null
  Column(
    Modifier.alpha(if (look.waiting != null && !look.waiting.failed) WAITING_ALPHA else 1f)
      .background(if (look.mine) colors.accentFill else colors.fillTertiary, shape)
      .litWhenGoneTo(handlers.lit?.takeIf { it.seq == look.seq }, shape, handlers.reducedMotion, handlers.litShown)
      // A page's picture is cut to the bubble's outline.
      .then(if (preview != null) Modifier.clip(shape) else Modifier)
      .padding(top = 8.dp, bottom = if (preview != null) 0.dp else 8.dp)
      // As wide as the widest of the quote and the words, the quote's rule across it; a line with a
      // link's page as wide as the page is drawn.
      .then(
        when {
          !wide -> Modifier.width(IntrinsicSize.Max)
          LocalDensity.current.fontScale >= ACCESSIBILITY_SCALE -> Modifier.fillMaxWidth()
          else -> Modifier.width(PREVIEW_WIDTH)
        }
      )
  ) {
    look.quote?.let { BubbleQuote(it, handlers.groupId, ink, inset = 12.dp, onOpen = onQuote) }
    // Past chatRules.foldLines lines, cut with … and 続きを読む under them, as they are laid out
    // (spec/chat.md, Long messages and shared days); opened, it stays open while the chat is.
    val unfolded = look.key in handlers.unfolded
    FoldedWords(
      words = { onLayout ->
        Text(
          messageText(look.content, look.mine, handlers, live),
          Modifier.padding(horizontal = 12.dp).onGloballyPositioned { links?.coordinates = it },
          style = MaterialTheme.typography.bodyLarge,
          color = ink,
          maxLines = if (unfolded) Int.MAX_VALUE else Chat.foldLines,
          overflow = TextOverflow.Ellipsis,
          onTextLayout = { layout ->
            onLayout(layout)
            links?.layout = layout
          },
        )
      },
      more = {
        Text(
          stringResource(R.string.chat_read_more),
          Modifier.padding(horizontal = 12.dp).padding(top = 4.dp).then(if (live) Modifier.clickable { handlers.unfold(look.key) } else Modifier),
          style = MaterialTheme.typography.bodyMedium,
          fontWeight = FontWeight.SemiBold,
          // In the color the bubble's links take.
          color = if (look.mine) ink else colors.accentDefault,
        )
      },
    )
    if (invitation != null) {
      Spacer(Modifier.height(8.dp))
      InviteCard(invitation, handlers.invite(invitation), Modifier.padding(horizontal = 8.dp)) { handlers.openLink(inviteLink(invitation)) }
    } else if (preview != null) {
      Spacer(Modifier.height(8.dp))
      PreviewCard(preview, ink) { handlers.openLink(preview.url) }
    }
  }
}

/**
 * Lit when its line is gone to (a quote, a pin): the accent over it inside its [shape]'s outline,
 * coming and going once over `chatRules.jumpFlashMs` with a band of shine sweeping across, still
 * with motion reduced (spec/chat.md, Pins). A bubble's and a card's alike; [onShown] once it has
 * shone, so it is not lit again as it is drawn again.
 */
@Composable
fun Modifier.litWhenGoneTo(lit: Lit?, shape: Shape, reducedMotion: Boolean, onShown: (Lit) -> Unit): Modifier {
  val light = remember { Animatable(0f) }
  val shine = remember { Animatable(0f) }
  LaunchedEffect(lit) {
    if (lit == null) return@LaunchedEffect
    if (reducedMotion) {
      light.snapTo(1f)
      delay(Chat.jumpFlashMs.toLong())
      light.snapTo(0f)
    } else {
      val half = Chat.jumpFlashMs / 2
      shine.snapTo(0f)
      coroutineScope {
        launch { shine.animateTo(1f, tween(Chat.jumpFlashMs, easing = LinearEasing)) }
        light.animateTo(1f, tween(half))
        light.animateTo(0f, tween(half))
      }
    }
    onShown(lit)
  }
  val accent = LocalThemeColors.current.accentDefault
  return drawWithContent {
    drawContent()
    if (light.value > 0f) {
      val outline = shape.createOutline(size, layoutDirection, this)
      drawOutline(outline, accent.copy(alpha = LIGHT * light.value))
      val x = size.width * (shine.value * 1.6f - 0.3f)
      drawOutline(
        outline,
        Brush.linearGradient(
          listOf(Color.Transparent, Color.White.copy(alpha = 0.25f * light.value), Color.Transparent),
          start = Offset(x - BAND, 0f),
          end = Offset(x + BAND, size.height),
        ),
      )
    }
  }
}

/**
 * A message's words: a mention as @ and the name, in its weight, in the accent in others' messages,
 * a tap on it opening that member's profile but the reader's own (spec/chat.md, Mentions).
 */
@Composable
private fun messageText(content: LineContent, mine: Boolean, handlers: MessageHandlers, live: Boolean): AnnotatedString {
  val accent = LocalThemeColors.current.accentDefault
  val nameOf = handlers.nameOf
  val words = content as? LineContent.Words ?: return AnnotatedString(lineWords(content, nameOf))
  val open by rememberUpdatedState(handlers.openProfile)
  val browse by rememberUpdatedState(handlers.openLink)
  val parts = remember(words.text) { textParts(words.text) }
  // None opens on the copy lifted over the line's menu.
  val opens =
    remember(parts, handlers.writers, handlers.me, handlers.openProfile != null, live) {
      if (live) mentioned(parts.mapNotNull { it.mention }, handlers).associateBy { it.userId } else emptyMap()
    }
  return remember(parts, mine, accent, nameOf, opens, live) {
    buildAnnotatedString {
      for (part in parts) {
        val url = part.url
        if (url != null) {
          // Underlined, in the accent in others' and the words' own color in one's own; a tap opens
          // it in the system's browser sheet (spec/chat.md, In a message).
          val link = SpanStyle(color = if (mine) Color.Unspecified else accent, textDecoration = TextDecoration.Underline)
          if (!live) withStyle(link) { append(part.text) }
          else withLink(LinkAnnotation.Clickable("$URL_TAG$url", TextLinkStyles(link, pressedStyle = link.merge(SpanStyle(background = accent.copy(alpha = PRESSED))))) { browse?.invoke(url) }) { append(part.text) }
          continue
        }
        val id = part.mention
        if (id == null) {
          append(part.text)
          continue
        }
        val style = SpanStyle(fontWeight = FontWeight.SemiBold, color = if (mine) Color.Unspecified else accent)
        val member = opens[id]
        if (member == null) withStyle(style) { append("@${nameOf(id)}") }
        else {
          // Pressed, it lights as a link does under the finger.
          val pressed = style.merge(SpanStyle(background = accent.copy(alpha = PRESSED)))
          withLink(LinkAnnotation.Clickable("mention:$id", TextLinkStyles(style, pressedStyle = pressed)) { open?.invoke(member) }) { append("@${nameOf(id)}") }
        }
      }
    }
  }
}

/**
 * The message [item] draws, null for what is not one (spec/chat.md, In a message; Screen readers):
 * read as who wrote it, the line it answers, its words, its time and how it stands. Answered by a
 * drag across when its menu has 返信: not one on its way.
 */
@Composable
fun messageLook(
  item: ChatItem,
  me: String?,
  writers: Map<String, GroupMemberRow>,
  direct: Boolean,
  /** The seqs of the chat's pinned lines. */
  pins: Set<Long>,
  quoteOf: @Composable (Long) -> LineQuote,
  nameOf: (String) -> String,
  /** What the server said of the group of an invitation a line's first link is, read with the line. */
  invite: @Composable (code: String) -> InviteAnswer? = { null },
): MessageLook? {
  val mine = stringResource(R.string.chat_me)
  val edited = stringResource(R.string.chat_edited)
  val pinnedWords = stringResource(R.string.chat_pinned_line)
  val sending = stringResource(R.string.chat_sending)
  val notSent = stringResource(R.string.chat_not_sent)
  return when (item) {
    is ChatItem.Line -> {
      val line = item.line
      if (line.content is LineContent.Notice || line.content == LineContent.Unsent || line.content == LineContent.Hidden) return null
      val own = line.authorId == me
      val pinned = line.seq in pins
      val quote = line.replyTo?.let { quoteOf(it) }
      val replying = quote?.let { stringResource(R.string.chat_reply_to_said, it.writer.orEmpty(), it.words) }
      val words = saidWords(line.content, nameOf)
      val said =
        listOfNotNull(
            if (own) mine else nameOf(line.authorId),
            replying,
            words,
            (line.content as? LineContent.Words)?.preview?.title,
            invitationOf(line.content)?.let { inviteWords(invite(it)) },
            clock(line.sentAtMs),
            pinnedWords.takeIf { pinned },
            edited.takeIf { (line.content as? LineContent.Words)?.edited == true },
            reactionWords(line.reactions, me),
          )
          .joinToString("、")
      MessageLook(
        key = item.key,
        mine = own,
        content = line.content,
        startsRun = item.startsRun,
        writer = writers[line.authorId].takeIf { !own },
        showsName = !direct,
        time = clock(line.sentAtMs).takeIf { item.showsTime },
        waiting = null,
        seq = line.seq,
        swipe = if (own) ReplySwipe.Leftward else ReplySwipe.Rightward,
        said = said,
        parts = partsOf(line.content, quote, ReactionsPart(line.reactions, counted = direct), poll = pollLook(line.content, own || writers[line.authorId]?.left == true, waiting = false)),
        pinned = pinned,
      )
    }
    is ChatItem.Waiting -> {
      val line = item.line
      val quote = line.replyTo?.let { quoteOf(it) }
      val replying = quote?.let { stringResource(R.string.chat_reply_to_said, it.writer.orEmpty(), it.words) }
      val page = (line.content as? LineContent.Words)?.preview?.title
      val said = listOfNotNull(mine, replying, saidWords(line.content, nameOf), page, if (line.failed) notSent else sending).joinToString("、")
      MessageLook(item.key, true, line.content, item.startsRun, null, false, null, line, null, null, said, partsOf(line.content, quote, reactions = null, poll = pollLook(line.content, canDecide = true, waiting = !line.failed), waiting = line))
    }
    else -> null
  }
}

/**
 * What a screen reader reads of a line's content (spec/chat.md, Screen readers): its words, a photo
 * by its shape, as nothing sent with it says more, and photos sent together as how many (3枚の写真).
 */
@Composable
private fun saidWords(content: LineContent, nameOf: (String) -> String): String =
  when {
    // What its writer did and each day it names, as the card shows them.
    content is LineContent.Shifts -> {
      val resources = LocalResources.current
      val said = rememberSaid(content, nameOf)
      (listOf(shiftChangeWhat(resources, said)) + shiftChangeDayLines(resources, said)).joinToString("、")
    }
    content !is LineContent.Photos -> lineWords(content, nameOf)
    content.photos.size > 1 -> stringResource(R.string.chat_photo_count, content.photos.size)
    else -> photoWords(content.photos.single())
  }

/** A photo as a screen reader says it: its shape, as the eye sees first (パノラマ past 1.8:1, as iOS's). */
@Composable
fun photoWords(photo: app.pochical.v1.ChatPhoto): String {
  if (photo.width <= 0 || photo.height <= 0) return stringResource(R.string.chat_photo)
  val aspect = photo.width.toDouble() / photo.height
  return stringResource(
    when {
      aspect > 1.8 -> R.string.chat_photo_panorama
      aspect > 1.1 -> R.string.chat_photo_wide
      aspect < 0.9 -> R.string.chat_photo_tall
      else -> R.string.chat_photo_square
    }
  )
}

/** A line as a screen reader has it: what it reads, its actions, and its menu opened by activating it, as the long press opens it. */
private fun androidx.compose.ui.semantics.SemanticsPropertyReceiver.lineSemantics(
  said: String,
  actions: List<CustomAccessibilityAction>,
  menuLabel: String,
  openMenu: () -> Unit,
) {
  contentDescription = said
  customActions = actions
  onClick(menuLabel) {
    openMenu()
    true
  }
}

/** The most custom actions Android takes on one element (its accessibility node's limit). */
private const val MOST_ACTIONS = 32

/** Where the bubble is in the window, whole: the list's clip would cut one scrolled partly out of sight. */
private fun LayoutCoordinates.unclipped(): Rect = Rect(positionInWindow(), size.toSize())

/**
 * What a line shows besides its words, in the order a screen reader offers their actions: its
 * reactions (none on a line on its way), the line it answers, the links of its words and its page.
 */
private fun partsOf(content: LineContent, quote: LineQuote?, reactions: ReactionsPart?, poll: PollPart?, waiting: WaitingLine? = null): List<LinePart> {
  val words = content as? LineContent.Words
  val textParts = words?.let { textParts(it.text) }.orEmpty()
  val links = textParts.mapNotNull { it.url }
  val mentions = textParts.mapNotNull { it.mention }
  // A first link that is one of Pochical's invitations shows the group in place of any page.
  val invitation = invitationOf(content)
  val photos = (content as? LineContent.Photos)?.let { PhotosPart(it.photos.size, waiting) } ?: (content as? LineContent.Sticker)?.let { StickerPart(waiting) }
  // シフト表で見る for a line sent, as its link under the card offers.
  val days = (content as? LineContent.Days)?.days?.firstOrNull()?.takeIf { waiting == null }?.let { DaysPart(LocalDate.parse(it)) }
  val shifts = (content as? LineContent.Shifts)?.let(::ShiftsPart)
  return listOfNotNull(
    days,
    shifts,
    photos,
    poll,
    reactions,
    quote?.let(::QuotePart),
    LinksPart(links).takeIf { links.isNotEmpty() },
    // A line's page is its first link's (firstLink), already offered with the words' links; its URL
    // is the one the group fetched, written as the server writes it, not as in the words.
    invitation?.let(::InvitePart),
    words?.preview?.takeIf { invitation == null }?.let { PagePart(it, inWords = links.isNotEmpty()) },
    MentionsPart(mentions).takeIf { mentions.isNotEmpty() },
  )
}

/** The code of a line's first link, when that is one of Pochical's invitations. */
private fun invitationOf(content: LineContent): String? =
  (content as? LineContent.Words)?.let { words -> textParts(words.text).firstNotNullOfOrNull { it.url } }?.let(::inviteCode)

/** A poll's part, for a line of days put to the vote; [canDecide] for its writer, or anyone once they left. */
private fun pollLook(content: LineContent, canDecide: Boolean, waiting: Boolean): PollPart? {
  val poll = content as? LineContent.Poll ?: return null
  return PollPart(PollLook(poll.poll, canDecide, waiting))
}

/** Shared days as their card, dimmed while on its way, lit as it is gone to. */
@Composable
private fun SharedDaysBody(shared: LineContent.Days, look: MessageLook, handlers: MessageHandlers) {
  val days = remember(shared.days) { shared.days.map(LocalDate::parse) }
  if (days.isEmpty()) return
  DayCard(
    days,
    handlers.dayMembers,
    handlers.groupId,
    Modifier.alpha(if (look.waiting != null) WAITING_ALPHA else 1f)
      .litWhenGoneTo(handlers.lit?.takeIf { it.seq == look.seq && look.seq != null }, RoundedCornerShape(Radius.lg), handlers.reducedMotion, handlers.litShown),
  )
}

/** A member's shifts changed as their card, in their own shape, lit as it is gone to. */
@Composable
private fun ShiftsBody(shifts: LineContent.Shifts, look: MessageLook, handlers: MessageHandlers) {
  val writer = if (look.mine) handlers.me?.let(handlers.writers::get) else look.writer
  ShiftChangeCard(
    shifts,
    writer,
    handlers.nameOf,
    Modifier.litWhenGoneTo(handlers.lit?.takeIf { it.seq == look.seq && look.seq != null }, RoundedCornerShape(Radius.lg), handlers.reducedMotion, handlers.litShown),
  )
}

/** How far in from its bubble's edge a photo answering a line sits. */
private val PHOTO_INSET = 4.dp

/** How wide a line with a link's page is (spec/chat.md, Albums: as wide as an album). */
private val PREVIEW_WIDTH = 240.dp

/** The text size from which a line takes nearly the screen's width (spec/chat.md, Text size and contrast). */
private const val ACCESSIBILITY_SCALE = 1.3f

/** How dim a line on its way is, as it would be on the chat's ground. */
internal const val WAITING_ALPHA = 0.6f

/**
 * Words and, under them only while they run past their lines, [more] (続きを読む): told in the same
 * pass the words are laid out in, as their layout comes before the rest is measured, so a long line
 * is laid out whole the first time rather than growing a frame later.
 */
@Composable
private fun FoldedWords(words: @Composable (onLayout: (TextLayoutResult) -> Unit) -> Unit, more: @Composable () -> Unit) {
  val cut = remember { BooleanArray(1) }
  Layout(content = {
    words { cut[0] = it.hasVisualOverflow }
    more()
  }) { measurables, constraints ->
    val text = measurables[0].measure(constraints)
    val under = if (cut[0]) measurables[1].measure(constraints.copy(minWidth = 0)) else null
    layout(maxOf(text.width, under?.width ?: 0), text.height + (under?.height ?: 0)) {
      text.place(0, 0)
      under?.place(0, text.height)
    }
  }
}

/** What a link's annotation is tagged with, before its URL. */
private const val URL_TAG = "url:"

/**
 * Where a message's words are laid out, for a long press to tell a link under the finger, whose own
 * menu it opens in place of the line's.
 */
class LinkHits {
  var layout: TextLayoutResult? = null
  var coordinates: LayoutCoordinates? = null

  /** The link at [window], a point in the window, if any: one of its characters drawn under it. */
  fun urlAt(window: Offset): String? {
    val layout = layout ?: return null
    val at = coordinates?.takeIf { it.isAttached }?.windowToLocal(window) ?: return null
    val text = layout.layoutInput.text
    // The nearest caret is either side of the character under the finger, if one is.
    val near = layout.getOffsetForPosition(at)
    val under = listOf(near, near - 1).firstOrNull { it in text.indices && layout.getBoundingBox(it).contains(at) } ?: return null
    return text.getLinkAnnotations(under, under + 1).firstNotNullOfOrNull { range ->
      (range.item as? LinkAnnotation.Clickable)?.tag?.takeIf { it.startsWith(URL_TAG) }?.removePrefix(URL_TAG)
    }
  }
}

/** How strong the accent lights a mention under the finger. */
private const val PRESSED = 0.2f

/** How strong the accent lights a line gone to. */
private const val LIGHT = 0.35f

/** Half the shine's band, in pixels across. */
private const val BAND = 80f

/** The keys that activate a line, as they do a button. */
private val ACTIVATING_KEYS = setOf(Key.Enter, Key.NumPadEnter, Key.Spacebar, Key.DirectionCenter)
