package app.pochical.widgets

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.datastore.preferences.core.Preferences
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.state.getAppWidgetState
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.state.PreferencesGlanceStateDefinition
import androidx.lifecycle.lifecycleScope
import app.pochical.PochicalTheme
import app.pochical.R
import app.pochical.SettingsPage
import app.pochical.groups.LocalGroupCalls
import app.pochical.groups.MemberAvatar
import app.pochical.calendar.calendarName
import app.pochical.kit.KeptCalendar
import app.pochical.kit.PhotoShelf
import app.pochical.kit.calendarPicked
import app.pochical.kit.PochicalKit
import app.pochical.kit.SyncedSettings
import app.pochical.kit.own
import dev.zacsweers.metro.AppScope
import dev.zacsweers.metro.ContributesIntoMap
import dev.zacsweers.metro.Inject
import dev.zacsweers.metro.binding
import dev.zacsweers.metrox.android.ActivityKey
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Editing a widget, Android's widget configuration screen, opened as the widget is placed and from
 * its long-press as it is edited: カレンダー, which of the person's calendars it reads, while they
 * keep two or more (spec/widgets.md, カレンダー); and for 次の休み and これから (次の休み with someone
 * or a group; これから with someone) 一緒に休む人 or 一緒に見る人, nobody or someone from each of the
 * person's groups under the group's name, 次の休み offering the group itself (みんな休み) too. Each
 * pick is kept as it is made; one that is the page's only question ends it. With nothing to choose,
 * the page ends as it opens.
 */
@ContributesIntoMap(AppScope::class, binding<Activity>())
@ActivityKey
@Inject
class WidgetWithActivity(private val settings: SyncedSettings, private val kit: PochicalKit) : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    val widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()
    // Left with back, the widget stays as it was, or is placed as nobody's: Android 10 and 11 ask
    // this as a widget is placed, which configuration_optional leaves to the person from 12 on.
    setResult(Activity.RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
    val widget =
      when (AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId)?.provider?.className) {
        NextOffWidgetReceiver::class.java.name -> NextOffWidget()
        UpcomingWidgetReceiver::class.java.name -> UpcomingWidget()
        SimpleWidgetReceiver::class.java.name -> SimpleWidget()
        CalendarWidgetReceiver::class.java.name -> CalendarWidget()
        NowWidgetReceiver::class.java.name -> NowWidget()
        else -> return finish()
      }
    val glanceId = GlanceAppWidgetManager(this).getGlanceIdBy(widgetId)
    lifecycleScope.launch {
      val device = settings.settings.first()
      val state = widget.getAppWidgetState<Preferences>(this@WidgetWithActivity, glanceId)
      val calendars = kit.calendars.first().own
      val picksCalendar = calendars.size > 1
      val picksWith = widget.chooses != PochicalWidget.Choosing.Nobody
      if (!picksCalendar && !picksWith) return@launch finish()

      // Kept in the widget's own state, and the widget drawn again from it; the page ends with a
      // pick when that was its only question.
      fun keep(key: Preferences.Key<String>, value: String?) {
        lifecycleScope.launch {
          updateAppWidgetState(this@WidgetWithActivity, PreferencesGlanceStateDefinition, glanceId) { kept ->
            kept.toMutablePreferences().apply { if (value == null) remove(key) else set(key, value) }
          }
          widget.update(this@WidgetWithActivity, glanceId)
          if (!(picksCalendar && picksWith)) finish()
        }
      }
      setContent {
        // The members' faces come through the group calls, as the group's screens' do.
        CompositionLocalProvider(LocalGroupCalls provides kit.groups) {
          PochicalTheme(device) {
            WidgetPage(
              widget.chooses,
              calendars.takeIf { picksCalendar }.orEmpty(),
              calendarPicked(state[WidgetCalendar.KEY], calendars.map { it.id.id }),
              WidgetChoice.of(state[WidgetChoice.KEY]),
              onBack = ::finish,
              onCalendar = { keep(WidgetCalendar.KEY, it) },
              onWith = { keep(WidgetChoice.KEY, it?.id) },
            )
          }
        }
      }
    }
  }

  @OptIn(ExperimentalMaterial3Api::class)
  @Composable
  private fun WidgetPage(
    chooses: PochicalWidget.Choosing,
    calendars: List<KeptCalendar>,
    calendar: String,
    with: WidgetChoice?,
    onBack: () -> Unit,
    onCalendar: (String) -> Unit,
    onWith: (WidgetChoice?) -> Unit,
  ) {
    val values = kit.database.values()
    val groups by remember(values) { values.choiceGroups() }.collectAsState(emptyList())
    // Picked here, so the radio buttons follow the taps while the page stays.
    var pickedCalendar by remember { mutableStateOf(calendar) }
    var kept by remember { mutableStateOf(with) }
    val offs = chooses == PochicalWidget.Choosing.PeopleAndGroups
    val title =
      when {
        chooses == PochicalWidget.Choosing.Nobody -> R.string.widget_calendar
        offs -> R.string.widget_with_off
        else -> R.string.widget_with_upcoming
      }
    fun onPick(choice: WidgetChoice?) {
      kept = choice
      onWith(choice)
    }
    SettingsPage(stringResource(title), onBack, collapsing = false) { padding ->
      LazyColumn(Modifier.selectableGroup(), contentPadding = padding) {
        if (calendars.isNotEmpty()) {
          if (chooses != PochicalWidget.Choosing.Nobody) item { Heading(stringResource(R.string.widget_calendar)) }
          items(calendars, key = { "calendar:${it.id.key}" }) {
            Choice(calendarName(it), it.id.id == pickedCalendar) {
              pickedCalendar = it.id.id
              onCalendar(it.id.id)
            }
          }
        }
        if (chooses == PochicalWidget.Choosing.Nobody) return@LazyColumn
        if (calendars.isNotEmpty()) item { Heading(stringResource(title)) }
        item { Choice(stringResource(R.string.widget_with_nobody), kept == null) { onPick(null) } }
        for (group in groups) {
          item(key = group.group.id) { Heading(group.group.name) }
          if (offs) {
            val whole = WidgetChoice.Group(group.group.id)
            item(key = whole.id) { Choice(stringResource(R.string.widget_with_everyone), kept == whole) { onPick(whole) } }
          }
          items(group.members, key = { "${group.group.id}:${it.userId}" }) { member ->
            val choice = WidgetChoice.Member(group.group.id, member.userId)
            Choice(member.name, kept == choice, face = { MemberAvatar(member.name, member.photoId, PhotoShelf.Group(group.group.id), 32.dp) }) {
              onPick(choice)
            }
          }
        }
      }
    }
  }

  @Composable
  private fun Heading(text: String) {
    Text(
      text,
      style = MaterialTheme.typography.titleSmall,
      color = MaterialTheme.colorScheme.primary,
      modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 8.dp).semantics { heading() },
    )
  }

  @Composable
  private fun Choice(title: String, picked: Boolean, face: (@Composable () -> Unit)? = null, onClick: () -> Unit) {
    ListItem(
      headlineContent = { Text(title) },
      leadingContent = { RadioButton(selected = picked, onClick = null) },
      trailingContent = face,
      modifier = Modifier.selectable(selected = picked, role = Role.RadioButton, onClick = onClick),
    )
  }
}
