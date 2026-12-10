package app.pochical.kit

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

/**
 * Which calendar, and whose: one of the person's own, or someone else's they edit in a group
 * (spec/sync-protocol.md, Editors), as two people may each have one of the same [id], the "" one
 * among them. Kept on the device as its [key].
 */
@Serializable(CalendarIdSerializer::class)
sealed interface CalendarId {
  /** The calendar's own id, which its values name it by (`calendar_id`). */
  val id: String

  /** One text naming both: a calendar of the person's own by its id alone, as before there were others'. */
  val key: String

  /** One of the person's own. */
  data class Own(override val id: String) : CalendarId {
    override val key: String
      get() = id
  }

  /** [ownerId]'s, which the person edits in the group [groupId]: read and entered in what the device holds of the group. */
  data class Others(val groupId: String, val ownerId: String, override val id: String) : CalendarId {
    override val key: String
      get() = "$groupId/$ownerId/$id"
  }

  companion object {
    /** The person's own calendar there was before calendars ([ORIGINAL_CALENDAR]). */
    val original = Own(ORIGINAL_CALENDAR)

    /** The calendar [key] names. */
    fun of(key: String): CalendarId {
      val parts = key.split("/", limit = 3)
      return if (parts.size == 3) Others(parts[0], parts[1], parts[2]) else Own(key)
    }
  }
}

internal object CalendarIdSerializer : KSerializer<CalendarId> {
  override val descriptor = PrimitiveSerialDescriptor("app.pochical.CalendarId", PrimitiveKind.STRING)

  override fun serialize(encoder: Encoder, value: CalendarId) = encoder.encodeString(value.key)

  override fun deserialize(decoder: Decoder): CalendarId = CalendarId.of(decoder.decodeString())
}
