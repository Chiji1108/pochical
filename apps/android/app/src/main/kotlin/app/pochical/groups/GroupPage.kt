package app.pochical.groups

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.R
import app.pochical.SettingsPage
import app.pochical.kit.GroupMemberRow
import app.pochical.kit.GroupRow

/**
 * The group [groupId] for one of its pages over the tabs, holding its socket while the page shows:
 * as the device holds it now, renamed meanwhile or not; null until it is read, or reaches the
 * device, as one just made may not have yet. A group the person is no longer in takes its pages
 * away with it (`RootNavigator.left`).
 */
@Composable
fun pageGroup(groupId: String): GroupRow? {
  HoldSocket(groupId)
  val values = LocalValues.current
  val groups by remember(values) { values.groups() }.collectAsStateWithLifecycle(null)
  return groups?.firstOrNull { it.id == groupId }
}

/**
 * One of a group's pages: [content] once the group is read, until then [loading], the page's own
 * bar titled [title] over a spinner, so the bar stays as the group comes.
 */
@Composable
fun GroupPage(
  groupId: String,
  title: String,
  onBack: () -> Unit,
  loading: @Composable (String) -> Unit = { SettingsPage(it, onBack, collapsing = false) { padding -> PageLoading(padding) } },
  content: @Composable (GroupRow) -> Unit,
) {
  val group = pageGroup(groupId)
  if (group != null) content(group) else loading(title)
}

/** A page's spinner while what it shows is read, in the middle of the room under its bar. */
@Composable
fun PageLoading(padding: PaddingValues) {
  Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
}

/** Everyone in the group, those who left too, as the group's socket last said. */
@Composable
fun members(groupId: String): List<GroupMemberRow> {
  val values = LocalValues.current
  val members by remember(values, groupId) { values.members(groupId) }.collectAsStateWithLifecycle(emptyList())
  return members
}

/** Something the person asked for did not go through: [title], and to try again online, unless trying again changes nothing. */
@Composable
fun FailedDialog(title: String, again: Boolean = true, onDismiss: () -> Unit) {
  AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text(title) },
    text = if (again) ({ Text(stringResource(R.string.try_again_online)) }) else null,
    confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.ok)) } },
  )
}
