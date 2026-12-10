package app.pochical.chat

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.DropdownMenuGroup
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenuPopup
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import app.pochical.LocalThemeColors
import app.pochical.R

// The app's menus in Material 3 Expressive's grouped menus: the chat's small ones from where they
// were opened (⋯ beside the title, the composer's ＋, a pin's long press, a line not sent's !, a
// profile's ⋯) and a line's own over the dimmed chat (LineMenu), and the others the app opens from a
// button (the calendar's save corner, a group's table, a photo's 写真を編集, the QR code's long press,
// a reminder's minutes), one piece, so they read alike.

/**
 * A menu from where it was opened: [items] in their groups (MenuGroups), [title] heading the first.
 * A pick closes it as it acts, as the system's menus do, but for an item turned on and off
 * ([LineMenuItem.checked]), which leaves it open for the next.
 */
@Composable
fun GroupedMenu(expanded: Boolean, onDismiss: () -> Unit, items: List<LineMenuItem>, title: String? = null) {
  DropdownMenuPopup(expanded, onDismissRequest = onDismiss) {
    MenuGroups(items, title, onPick = { item ->
      if (item.checked == null) onDismiss()
      item.run()
    })
  }
}

/**
 * [items] as Material 3 Expressive groups them, a group starting at each item that [LineMenuItem.startsGroup]:
 * each group a rounded card a small gap from the next, its first and last item rounder, each item's
 * symbol before its words, a destructive one in the danger color, and of a choice the one in use
 * checked, as each item turned on is. [item] adds to each item's modifier, by its place in [items] and
 * its shape.
 */
@Composable
fun ColumnScope.MenuGroups(
  items: List<LineMenuItem>,
  title: String? = null,
  onPick: (LineMenuItem) -> Unit,
  item: @Composable (index: Int, shape: Shape) -> Modifier = { _, _ -> Modifier },
) {
  val colors = LocalThemeColors.current
  val groups = remember(items) { groupsOf(items) }
  groups.forEachIndexed { at, group ->
    if (at > 0) Spacer(Modifier.height(MenuDefaults.GroupSpacing))
    DropdownMenuGroup(shapes = MenuDefaults.groupShape(at, groups.size)) {
      if (at == 0 && title != null) MenuDefaults.DropdownMenuGroupLabel { Text(title) }
      group.forEachIndexed { place, (index, entry) ->
        val tint = if (entry.destructive) colors.dangerDefault else MaterialTheme.colorScheme.onSurface
        val shapes = MenuDefaults.itemShape(place, group.size)
        // The one of a choice in use, and each item turned on, checked where an item's symbol goes, the
        // others' words in line with it.
        val on = entry.selected ?: entry.checked
        val icon = if (on == true) R.drawable.ic_check else entry.icon
        DropdownMenuItem(
          onClick = { onPick(entry) },
          text = {
            Column {
              Text(entry.label, color = tint)
              if (entry.note != null) Text(entry.note, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
          },
          shape = shapes.shape,
          leadingIcon =
            when {
              icon != null -> ({ Icon(painterResource(icon), contentDescription = null, tint = tint) })
              // The check unseen, so the words stay where the checked one's are.
              on != null -> ({ Icon(painterResource(R.drawable.ic_check), contentDescription = null, tint = Color.Transparent) })
              else -> null
            },
          modifier = item(index, shapes.shape).semantics {
            entry.selected?.let { selected = it }
            entry.checked?.let {
              role = Role.Checkbox
              toggleableState = ToggleableState(it)
            }
          },
        )
      }
    }
  }
}

/** The items in their groups, each with its place among them all. */
private fun groupsOf(items: List<LineMenuItem>): List<List<IndexedValue<LineMenuItem>>> {
  val groups = mutableListOf<MutableList<IndexedValue<LineMenuItem>>>()
  for (item in items.withIndex()) {
    if (groups.isEmpty() || item.value.startsGroup) groups += mutableListOf<IndexedValue<LineMenuItem>>()
    groups.last() += item
  }
  return groups
}
