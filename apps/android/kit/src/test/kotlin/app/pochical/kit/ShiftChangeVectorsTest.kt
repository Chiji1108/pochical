package app.pochical.kit

import app.pochical.design.SHIFT_CHANGE_LINES
import app.pochical.v1.chatContent
import app.pochical.v1.chatLine
import app.pochical.v1.chatShiftChange
import app.pochical.v1.pattern
import app.pochical.v1.shiftChangeDay
import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * spec/vectors/shift-changes.json: a line of shifts changed reads the same from its days as from its
 * notification's arguments, as the server lays them out. The words themselves are the app's
 * strings; here, what they are made of.
 */
class ShiftChangeVectorsTest {
  @Serializable
  data class ShiftChangeVectors(val said: List<Said>, val dayChanged: DayChangedCases, val pages: List<Pages>) {
    @Serializable data class Step(val `do`: String, val before: Long? = null, val first: Long? = null, val atStart: Boolean? = null, val asks: Long?)

    @Serializable data class Pages(override val name: String, val steps: List<Step>) : VectorCase

    @Serializable data class Day(val date: String, val before: String? = null, val after: String? = null)

    @Serializable
    data class Said(
      override val name: String,
      val calendar: String = "",
      val owner: String? = null,
      val reader: String? = null,
      val days: List<Day>,
      val args: List<String>,
      val what: String,
      val lines: List<String>,
    ) : VectorCase {
      /** Whose the shifts are to the line's reader, a member or their owner. */
      val ofOwner
        get() = owner?.let { ShiftsOwner(it, mine = reader == "owner") }
    }

    @Serializable data class Line(val seq: Long, val author: String, val owner: String = "", val calendar: String, val sentAtMs: Long, val days: List<Day>)

    @Serializable data class Changed(val sentAtMs: Long, val before: String? = null)

    @Serializable
    data class DayChangedCase(override val name: String, val member: String, val calendar: String, val date: String, val expected: Changed?) : VectorCase

    @Serializable data class DayChangedCases(val lines: List<Line>, val cases: List<DayChangedCase>)
  }

  private val vectors = vectors<ShiftChangeVectors>("shift-changes")

  /** What a line says as its parts: the months filled, or each day named as `date before→after` and the rest. */
  private fun partsOf(said: ShiftChangeSaid?): List<String> {
    val whose = said?.owner?.let { if (it.mine) "あなたの" else "${it.name}さんの" }.orEmpty()
    return when (said) {
      is ShiftChangeSaid.Filled -> listOf(if (said.calendar.isEmpty()) "$whose${said.months}のシフトを入力しました" else "「${said.calendar}」に${said.months}分を入力しました")
      is ShiftChangeSaid.Changed ->
        listOf(if (said.calendar.isEmpty()) "${whose}シフトを変更しました" else "「${said.calendar}」を変更しました") +
          said.named.map { "${it.date} ${it.before.name}→${if (it.hasAfter()) it.after.name else "未入力"}" } +
          listOfNotNull(said.rest.takeIf { it > 0 }?.let { "ほか${it}日" })
      null -> emptyList()
    }
  }

  /** The vector's words with each day as its date: 9月26日(土) is 2026-09-26. */
  private fun ShiftChangeVectors.Said.parts(): List<String> {
    val named = days.filter { it.before != null }.map { it.date }.take(SHIFT_CHANGE_LINES)
    return listOf(what) + lines.zip(named) { line, date -> "$date ${line.substringAfter(' ')}" } + lines.drop(named.size)
  }

  private fun change(days: List<ShiftChangeVectors.Day>, ofId: String = "", called: String = "", owner: String = "") = chatShiftChange {
    ownerId = owner
    calendarId = ofId
    calendarName = called
    this.days +=
      days.map { day ->
        shiftChangeDay {
          date = day.date
          day.before?.let { before = pattern { name = it } }
          day.after?.let { after = pattern { name = it } }
        }
      }
  }

  @Test
  fun aLineSaysTheSameFromItsDaysAsTheVectorsSay() =
    vectors.said.checkEach({ it.parts() }) { case -> partsOf(shiftChangeSaid(change(case.days, called = case.calendar), case.ofOwner)) }

  @Test
  fun aDaysSheetSaysWhenItLastChangedAsTheVectorsSay() {
    val lines =
      vectors.dayChanged.lines.map { line ->
        ChatLine.of(
          chatLine {
            threadId = GROUP_THREAD
            seq = line.seq
            authorId = line.author
            sentAtMs = line.sentAtMs
            opId = "op-${line.seq}"
            content = chatContent { shifts = change(line.days, ofId = line.calendar, owner = line.owner) }
          }
        )
      }
    vectors.dayChanged.cases.checkEach({ it.expected?.let { DayChanged(it.sentAtMs, it.before) } }) { case ->
      dayChanged(lines, case.member, case.calendar, case.date)
    }
  }

  @Test
  fun aNotificationSaysTheSameFromTheServersArguments() =
    vectors.said.checkEach({ it.parts() }) { case -> partsOf(shiftChangeSaidOfPush(case.args, case.calendar, case.ofOwner)) }

  @Test
  fun shiftChangesPageBackAsTheVectorsSay() {
    for (vector in vectors.pages) {
      val paging = ShiftChangesPaging()
      for ((index, step) in vector.steps.withIndex()) {
        when (step.`do`) {
          "opened" -> {}
          "seen" -> paging.inSight = true
          "gone" -> paging.inSight = false
          "page" -> paging.take(ShiftChangesPage(step.before ?: 0, step.first, step.atStart ?: false))
          "dropped" -> paging.dropped()
          "unasked" -> paging.unasked(step.before ?: 0)
          else -> error("an unknown step ${step.`do`}")
        }
        assertEquals("${vector.name}, step $index: ${step.`do`}", step.asks, paging.ask())
      }
    }
  }
}
