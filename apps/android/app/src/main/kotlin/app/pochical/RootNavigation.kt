package app.pochical

import android.content.Context
import android.content.SharedPreferences
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSerializable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.edit
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.navigation3.runtime.NavBackStack
import androidx.navigation3.runtime.NavKey
import androidx.navigation3.runtime.serialization.NavBackStackSerializer
import app.pochical.design.Chat
import app.pochical.kit.CalendarId
import app.pochical.repeat.RepeatMode
import java.time.LocalDate
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

// The app's one navigation, as iOS's RootNavigation: every page is pushed
// over the tabs rather than inside one, so the tab bar goes away with the
// screen under it as the page comes, and comes back as it goes, a
// predictive back included (spec/chat.md, The chat's page). On a wide
// window グループ's and 設定's pages open beside the tabs instead, the same
// pages in the same order (TabPanes).

/**
 * The app's tabs, as /design's tab bar has them, the first the one the app opens on. On a wide
 * window a tab with [noneOpen] keeps its pages beside it, saying that until one is opened; the
 * others' pages come over them, as on a phone (spec/chat.md, The chat's page).
 */
enum class RootTab(
  @param:StringRes val title: Int,
  @param:DrawableRes val icon: Int,
  @param:DrawableRes val selectedIcon: Int,
  val noneOpen: NoneOpen? = null,
) {
  Calendar(R.string.tab_calendar, R.drawable.ic_calendar, R.drawable.ic_calendar_filled),
  Groups(R.string.tab_groups, R.drawable.ic_groups, R.drawable.ic_groups_filled, NoneOpen(R.string.tab_groups_none_open, R.drawable.ic_forum)),
  Settings(R.string.tab_settings, R.drawable.ic_settings, R.drawable.ic_settings_filled, NoneOpen(R.string.tab_settings_none_open, R.drawable.ic_settings)),
}

/** What the side beside a tab says, with its symbol, while no page is open there. */
class NoneOpen(@param:StringRes val text: Int, @param:DrawableRes val icon: Int)

/** What the navigation shows: the tabs at its root, and the pages over them. */
sealed interface RootRoute

/** The tabs, under every page. */
data object Tabs : RootRoute

/** A page over the tabs. */
@Serializable
sealed interface RootPage : RootRoute, NavKey {
  /**
   * The group a page is of, none for a page of no group: it goes as the user leaves that group
   * ([RootNavigator.left]).
   */
  val groupId: String?
    get() = null

  /**
   * The person's calendar a page edits, bound to as it opens ([boundCalendar]), none for a page of
   * no one calendar: it goes once that calendar is gone ([RootNavigator.calendarsKept]).
   */
  val calendarId: CalendarId?
    get() = null

  /** アカウント, from 設定. */
  @Serializable data object Account : RootPage

  /** 外観, from 設定's 表示. */
  @Serializable data object Appearance : RootPage

  /** スタイル, from 設定's 表示. */
  @Serializable data object Style : RootPage

  /** カレンダー, the calendars' page, from the calendar menu and from 設定's 表示. */
  @Serializable data object Calendars : RootPage

  /** カレンダーを追加, from the calendar menu or カレンダー. */
  @Serializable data object NewCalendar : RootPage

  /** The questions カレンダーを追加's calendar of shifts, named [name], asks for its patterns, as はじめの設定's. */
  @Serializable data class NewCalendarJob(val name: String) : RootPage

  /** カレンダーの設定 for the calendar [calendarId], from カレンダー. */
  @Serializable data class CalendarOptions(override val calendarId: CalendarId) : RootPage

  /** チャット, from 設定's 通知. */
  @Serializable data object ChatNotifications : RootPage

  /** リマインド, from 設定's 通知. */
  @Serializable data object Reminders : RootPage

  /** A reminder `id` to change, or none to add one, from リマインド. */
  @Serializable data class ReminderEditor(val id: String?) : RootPage

  /** 画像で保存 of [calendarId] for the page `month` ("YYYY-MM") names, from the calendar's heading. */
  @Serializable data class MonthPicture(override val calendarId: CalendarId, val month: String) : RootPage

  /** 端末カレンダーに追加 of [calendarId] for the page `month` ("YYYY-MM") names, from the calendar's heading. */
  @Serializable data class DeviceCalendar(override val calendarId: CalendarId, val month: String) : RootPage

  /** 入れるシフト of [calendarId], from 端末カレンダーに追加 for `month`. */
  @Serializable data class DeviceCalendarPatterns(override val calendarId: CalendarId, val month: String) : RootPage

  /** シフト of [calendarId] for the day `date` ("YYYY-MM-DD"), from its detail. */
  @Serializable data class ShiftChoice(override val calendarId: CalendarId, val date: String) : RootPage

  /** グループを作る, from グループ. */
  @Serializable data object NewGroup : RootPage

  /** メンバーを招待, from a group's bar or its settings, and once it is made. */
  @Serializable data class GroupInvite(override val groupId: String) : RootPage

  /** グループの設定, from a group's bar. */
  @Serializable data class GroupSettings(override val groupId: String) : RootPage

  /** グループを編集, from its settings. */
  @Serializable data class GroupEdit(override val groupId: String) : RootPage

  /** 終了日, from its settings. */
  @Serializable data class GroupEnd(override val groupId: String) : RootPage

  /**
   * Whether the group is shown the person's calendar [calendarId], whether its changes are told
   * there, and who there edits it: from カレンダーの設定, titled with the group ([titledByGroup]), or
   * the group's settings, with the calendar.
   */
  @Serializable data class GroupCalendar(override val groupId: String, override val calendarId: CalendarId, val titledByGroup: Boolean) : RootPage

  /** 編集できる人 of the person's calendar [calendarId] in the group, from the page of the two. */
  @Serializable data class CalendarEditors(override val groupId: String, override val calendarId: CalendarId) : RootPage

  /** このグループでのあなた, from its settings. */
  @Serializable data class GroupProfile(override val groupId: String) : RootPage

  /**
   * みんなのシフト, from the group's hub: on `date` ("YYYY-MM-DD") with its sheet up when given; from
   * a member's shifts changed (シフト表で見る), on 1人ずつ for `person`'s `calendar`, at the month of the
   * first of `changed` ("YYYY-MM-DD"), each of them dotted until the page is left.
   */
  @Serializable
  data class GroupShifts(
    override val groupId: String,
    val date: String? = null,
    val person: String? = null,
    val calendar: String = "",
    val changed: List<String> = emptyList(),
  ) : RootPage

  /**
   * A chat of the group's, `threadId` its own (全体チャット) or a one-to-one chat, from its hub; with
   * `sharing` ("YYYY-MM-DD") from みんなのシフト's 全体チャットで共有, the day set over its composer; with
   * `line`, from シフトの変更, gone to that line as it opens.
   */
  @Serializable data class Chat(override val groupId: String, val threadId: String, val sharing: String? = null, val line: Long? = null) : RootPage

  /** 写真, the photos of a chat alone, from its ⋯. */
  @Serializable data class ChatPhotos(override val groupId: String, val threadId: String) : RootPage

  /** シフトの変更, the members' shifts changed in 全体チャット alone, from its ⋯. */
  @Serializable data class ShiftChanges(override val groupId: String) : RootPage

  /** QRコードで参加, from グループ. */
  @Serializable data object Scan : RootPage

  /** 参加の画面 for the invitation `code`, from its link or its QR code. */
  @Serializable data class Join(val code: String) : RootPage

  /** シフトパターン of [calendarId], the one shown, from 設定. */
  @Serializable data class Patterns(override val calendarId: CalendarId) : RootPage

  /** パターンを追加 to [calendarId], from シフトパターン. */
  @Serializable data class AddPattern(override val calendarId: CalendarId) : RootPage

  /** パターンを編集 for [calendarId]'s pattern `id`, or with `isNew` a pattern made from scratch under that id. */
  @Serializable data class PatternEditor(override val calendarId: CalendarId, val id: String, val isNew: Boolean = false) : RootPage

  /** 繰り返し of [calendarId], the one shown, from 設定. */
  @Serializable data class Repeat(override val calendarId: CalendarId) : RootPage

  /** The period of [calendarId]'s 繰り返し starting on `start` ("YYYY-MM-DD"). */
  @Serializable data class RepeatPeriod(override val calendarId: CalendarId, val start: String) : RootPage

  /** An order of [calendarId] typed on the calendar, set as `mode` says. */
  @Serializable data class RepeatEditor(override val calendarId: CalendarId, val mode: RepeatMode) : RootPage

  /** 繰り返しをやめる of [calendarId], from 繰り返し. */
  @Serializable data class StopRepeat(override val calendarId: CalendarId) : RootPage

  /** プロフィール, from 設定. */
  @Serializable data object Profile : RootPage

  /** 一緒に働く人, from 設定. */
  @Serializable data object Coworkers : RootPage

  /** Someone of 一緒に働く人, by `id`. */
  @Serializable data class CoworkerEditor(val id: String) : RootPage

  /** 新しい仕事にする of [calendarId], from シフトパターン. */
  @Serializable data class JobChange(override val calendarId: CalendarId) : RootPage

  /** ライセンス, from 設定's ポチカルについて. */
  @Serializable data object Licenses : RootPage

  /** One of ライセンス's, by its `id`. */
  @Serializable data class License(val id: String) : RootPage
}

/**
 * The tab shown and the pages over it, bottom first, and the way to open
 * more: every page over the tabs is pushed through it. The tabs are always
 * the root, so no page can go under them and a back cannot take them away.
 */
@Stable
class RootNavigator(
  private val pages: NavBackStack<RootPage>,
  tab: MutableState<RootTab>,
  openGroup: MutableState<String?> = mutableStateOf(null),
) {
  var tab by tab
    private set

  /** The group open in グループ, picked there; the first while none is, or once the one picked is gone. */
  var openGroup by openGroup
    private set

  /** The tabs, then the pages over them, as the navigation shows them. */
  val routes: List<RootRoute>
    get() = listOf(Tabs) + pages

  /** Opens `page` over those open. */
  fun open(page: RootPage) {
    pages.add(page)
  }

  /**
   * Opens `page` from the tabs, in place of the pages open: on a wide window those beside the tabs,
   * as a list's item takes the detail's place, so the same chat picked again stays the one open; on
   * a phone none are open while the tabs show.
   */
  fun show(page: RootPage) {
    if (pages.singleOrNull() == page) return
    pages.clear()
    pages.add(page)
  }

  /**
   * Opens the chat [chat] in place of a copy of it lower down, as 全体チャットで共有 does from
   * みんなのシフト opened from the chat: one chat, its draft kept as it was left, rather than two.
   */
  fun openChat(chat: RootPage.Chat) {
    pages.removeAll { it is RootPage.Chat && it.groupId == chat.groupId && it.threadId == chat.threadId }
    pages.add(chat)
  }

  /** Opens `page` unless it is the one on top already, as a link opened twice is. */
  fun openOnce(page: RootPage) {
    if (pages.lastOrNull() != page) pages.add(page)
  }

  /** Puts `page` in place of the top page, as a code read opens its join screen in the scanner's place. */
  fun replace(page: RootPage) {
    if (pages.isNotEmpty()) pages.removeAt(pages.lastIndex)
    pages.add(page)
  }

  /**
   * Goes to `tab`, as a tap on it does, without the pages of the tab left: none are open while the
   * tab bar shows on a phone, and on a wide screen those beside the tabs close with it.
   */
  fun select(tab: RootTab) {
    if (tab != this.tab) pages.clear()
    this.tab = tab
  }

  /** Opens the group [groupId] in グループ, as its tab in the rail does, without the pages of the one left. */
  fun pickGroup(groupId: String) {
    pages.clear()
    openGroup = groupId
  }

  /**
   * Shows the group [groupId] in グループ, as one made or joined is, with [page] over the tabs in
   * place of the pages open, or none.
   */
  fun showGroup(groupId: String, page: RootPage? = null) {
    showOver(RootTab.Groups, page)
    openGroup = groupId
  }

  /** Shows [page], or none, over [tab] alone, in place of the pages open, as a notification's chat opens. */
  fun showOver(tab: RootTab, page: RootPage?) {
    pages.clear()
    page?.let(pages::add)
    this.tab = tab
  }

  /** The day a link asks the calendar to open, until it has. */
  var openingDay by mutableStateOf<DayOpening?>(null)

  /**
   * Shows [day] of the calendar [calendar], shown already, opened as a tap opens it, in place of the
   * pages open (spec/widgets.md, Opening the app).
   */
  fun showDay(day: LocalDate, calendar: CalendarId) {
    pages.clear()
    tab = RootTab.Calendar
    openingDay = DayOpening(day, calendar)
  }

  /**
   * The user is out of the group [groupId], as their own socket says (left from elsewhere, taken
   * out, or the group ended, spec/sync-protocol.md, A group's end): its pages go, every one of them
   * and whichever is on top, back to the tabs. Only this closes a group's pages as the app runs,
   * never the list of groups as it changes: a Reset of the user's socket empties that list for a
   * moment, and a group just made is not in it yet.
   */
  fun left(groupId: String) {
    pages.removeAll { it.groupId == groupId }
  }

  /**
   * The pages as they are restored, kept from before the screen was last made, to the groups the
   * device holds then, [held]: a group left while nothing was there to hear of it ([left]) takes
   * its pages with it. The chat with Pochical's people is of no group.
   */
  fun restored(held: Set<String>) {
    pages.removeAll { page -> page.groupId.let { it != null && it != Chat.supportPlace && it !in held } }
  }

  /**
   * The person keeps the calendars [kept] (never none once read): the pages of one gone, deleted on
   * this device or another, go, every one of them and whichever is on top, so none edits another
   * calendar in its place (spec/calendar.md, Calendars).
   */
  fun calendarsKept(kept: Collection<CalendarId>) {
    pages.removeAll { page -> page.calendarId.let { it != null && it !in kept } }
  }

  /** Takes away every page, back to the tabs, as leaving a group does from its pages. */
  fun closePages() {
    pages.clear()
  }

  /** Whether a back on the tabs, no page over them, goes to the first tab rather than leaving the app. */
  val backGoesToFirstTab: Boolean
    get() = pages.isEmpty() && tab != RootTab.entries.first()

  /**
   * Takes away the top page; with none, goes to the first tab, as Android's
   * tabs go back to the one the app opens on before the app goes.
   */
  fun back() {
    if (pages.isNotEmpty()) pages.removeAt(pages.lastIndex) else tab = RootTab.entries.first()
  }

  /** Takes away the top `count` pages at once, as a page made from the one under it goes back past both. */
  fun back(count: Int) {
    repeat(minOf(count, pages.size)) { pages.removeAt(pages.lastIndex) }
  }
}

/**
 * The navigation as a page asks it: what the page asks while it is not
 * settled in front, coming or going, is dropped, so a second tap while a
 * page comes cannot open it twice (Navigation 3's dropUnlessResumed).
 */
class PageNavigation(private val navigator: RootNavigator, private val lifecycle: Lifecycle) {
  val tab: RootTab
    get() = navigator.tab

  fun open(page: RootPage) = whenSettled { navigator.open(page) }

  fun show(page: RootPage) = whenSettled { navigator.show(page) }

  fun replace(page: RootPage) = whenSettled { navigator.replace(page) }

  fun openChat(chat: RootPage.Chat) = whenSettled { navigator.openChat(chat) }

  fun select(tab: RootTab) = whenSettled { navigator.select(tab) }

  fun pickGroup(groupId: String) = whenSettled { navigator.pickGroup(groupId) }

  fun back() = whenSettled { navigator.back() }

  fun back(count: Int) = whenSettled { navigator.back(count) }

  private fun whenSettled(action: () -> Unit) {
    if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) action()
  }
}

/** The navigation as the page this is in asks it. */
@Composable
fun rememberPageNavigation(navigator: RootNavigator): PageNavigation {
  val lifecycle = LocalLifecycleOwner.current.lifecycle
  return remember(navigator, lifecycle) { PageNavigation(navigator, lifecycle) }
}

/**
 * A navigator kept across a configuration change and the process's death, and the group open in
 * グループ kept on the device besides, so the app opens on it again however it was closed, a
 * force-quit included (spec/shift-patterns.md).
 */
@Composable
fun rememberRootNavigator(): RootNavigator {
  val pages =
    rememberSerializable(serializer = KeptPages) {
      NavBackStack<RootPage>()
    }
  val tab = rememberSaveable { mutableStateOf(RootTab.entries.first()) }
  val context = LocalContext.current
  val openGroup = remember(context) { KeptGroup(context.getSharedPreferences(KeptGroup.FILE, Context.MODE_PRIVATE)) }
  return remember(pages, tab, openGroup) { RootNavigator(pages, tab, openGroup) }
}

/**
 * The pages as they are kept over the process's death. Those kept by the version before an update
 * may name a page this one no longer has: the app then opens on its tabs, with none over them.
 */
internal object KeptPages : KSerializer<NavBackStack<RootPage>> {
  private val pages = NavBackStackSerializer(RootPage.serializer())

  override val descriptor = pages.descriptor

  override fun serialize(encoder: Encoder, value: NavBackStack<RootPage>) = pages.serialize(encoder, value)

  override fun deserialize(decoder: Decoder): NavBackStack<RootPage> =
    try {
      pages.deserialize(decoder)
    } catch (_: SerializationException) {
      NavBackStack()
    }
}

/** The group open in グループ, read from the device and kept there as it is picked. */
private class KeptGroup(private val kept: SharedPreferences, private val state: MutableState<String?> = mutableStateOf(kept.getString(KEY, null))) :
  MutableState<String?> by state {
  override var value: String?
    get() = state.value
    set(id) {
      state.value = id
      kept.edit { putString(KEY, id) }
    }

  override fun component2(): (String?) -> Unit = { value = it }

  companion object {
    const val FILE = "open-group"
    private const val KEY = "id"
  }
}

/** A day a link opens, of the calendar it is shown in, which the calendar opens once it shows that one. */
data class DayOpening(val day: LocalDate, val calendar: CalendarId)
