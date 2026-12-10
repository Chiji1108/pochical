package app.pochical

import androidx.navigation3.runtime.NavBackStack
import androidx.navigation3.runtime.NavKey
import androidx.navigation3.runtime.serialization.NavBackStackSerializer
import androidx.savedstate.serialization.decodeFromSavedState
import androidx.savedstate.serialization.encodeToSavedState
import app.pochical.kit.CalendarId
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The pages over the tabs, as they are restored after the process's death. */
@RunWith(RobolectricTestRunner::class)
class KeptPagesTest {
  /** The pages of a version before this one, with one this one has no longer. */
  @Serializable
  private sealed interface OldPage : NavKey {
    @Serializable @SerialName("app.pochical.RootPage.Removed") data object Removed : OldPage
  }

  @Test
  fun thePagesOpenAreOpenAgain() {
    val pages = listOf(RootPage.Calendars, RootPage.CalendarOptions(CalendarId.original), RootPage.GroupCalendar("g", CalendarId.original, titledByGroup = true), RootPage.CalendarEditors("g", CalendarId.original))
    val kept = encodeToSavedState(KeptPages, NavBackStack(*pages.toTypedArray()))
    assertEquals(pages, decodeFromSavedState(KeptPages, kept).toList())
  }

  @Test
  fun aPageAnUpdateTookAwayOpensTheAppOnItsTabs() {
    val kept = encodeToSavedState(NavBackStackSerializer(OldPage.serializer()), NavBackStack<OldPage>(OldPage.Removed))
    assertEquals(emptyList<RootPage>(), decodeFromSavedState(KeptPages, kept).toList())
  }
}
