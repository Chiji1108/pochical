package app.pochical.kit

import app.pochical.design.SHIFT_CHANGE_LINES
import app.pochical.v1.chatShiftChange
import app.pochical.v1.pattern
import app.pochical.v1.shiftChangeDay
import kotlinx.serialization.Serializable
import org.junit.Test

/**
 * spec/vectors/shift-changes.json: a line of shifts changed reads the same from its days as from its
 * notification's arguments, as the server lays them out. The words themselves are the app's
 * strings; here, what they are made of.
 */
class ShiftChangeVectorsTest {
  @Serializable
  data class ShiftChangeVectors(val said: List<Said>) {
    @Serializable data class Day(val date: String, val before: String? = null, val after: String? = null)

    @Serializable
    data class Said(override val name: String, val days: List<Day>, val args: List<String>, val what: String, val lines: List<String>) :
      VectorCase
  }

  private val vectors = vectors<ShiftChangeVectors>("shift-changes")

  /** What a line says as its parts: the months filled, or each day named as `date before→after` and the rest. */
  private fun partsOf(said: ShiftChangeSaid?): List<String> =
    when (said) {
      is ShiftChangeSaid.Filled -> listOf("${said.months}のシフトを入力しました")
      is ShiftChangeSaid.Changed ->
        listOf("シフトを変更しました") +
          said.named.map { "${it.date} ${it.before.name}→${if (it.hasAfter()) it.after.name else "未入力"}" } +
          listOfNotNull(said.rest.takeIf { it > 0 }?.let { "ほか${it}日" })
      null -> emptyList()
    }

  /** The vector's words with each day as its date: 9月26日(土) is 2026-09-26. */
  private fun ShiftChangeVectors.Said.parts(): List<String> {
    val named = days.filter { it.before != null }.map { it.date }.take(SHIFT_CHANGE_LINES)
    return listOf(what) + lines.zip(named) { line, date -> "$date ${line.substringAfter(' ')}" } + lines.drop(named.size)
  }

  @Test
  fun aLineSaysTheSameFromItsDaysAsTheVectorsSay() =
    vectors.said.checkEach({ it.parts() }) { case ->
      partsOf(
        shiftChangeSaid(
          chatShiftChange {
            days +=
              case.days.map { day ->
                shiftChangeDay {
                  date = day.date
                  day.before?.let { before = pattern { name = it } }
                  day.after?.let { after = pattern { name = it } }
                }
              }
          }
        )
      )
    }

  @Test
  fun aNotificationSaysTheSameFromTheServersArguments() =
    vectors.said.checkEach({ it.parts() }) { case -> partsOf(shiftChangeSaidOfPush(case.args)) }
}
