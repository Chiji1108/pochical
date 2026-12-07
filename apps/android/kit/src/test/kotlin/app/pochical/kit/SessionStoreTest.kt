package app.pochical.kit

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

/**
 * Bytes kept in memory, as Block Store keeps them; [reachable] false as without Play services,
 * [writable] false for a store that went out of reach between a read and a write, and [failure]
 * what a read throws that the store did not foresee. A read answers once [answer] is complete,
 * reachable or not as the store was when it was asked.
 */
internal class MemoryBytes : KeptBytes {
  @Volatile var bytes: ByteArray? = null
  @Volatile var reachable = true
  @Volatile var writable = true
  @Volatile var failure: Exception? = null
  /** How many reads were asked for. */
  val reads = java.util.concurrent.atomic.AtomicInteger()
  @Volatile var answer: CompletableDeferred<Unit>? = null

  override suspend fun read(): ByteArray? {
    reads.incrementAndGet()
    val reachableAsked = reachable
    answer?.await()
    failure?.let { throw it }
    if (!reachableAsked) throw StoreUnreachable(IllegalStateException("Play services unavailable"))
    return bytes
  }

  override suspend fun write(bytes: ByteArray) {
    if (!reachable || !writable) throw StoreUnreachable(IllegalStateException("Play services unavailable"))
    this.bytes = bytes
  }
}

class SessionStoreTest {
  private val kept = MemoryBytes()
  private val store = SessionStore(kept)

  @Test
  fun aSessionKeptIsReadBackWithItsAccount() = runBlocking {
    assertNull(store.read())
    val session = StoredSession("token", "user", linked = LinkedAccount(LinkedAccount.Provider.Google, "a@example.com"))
    store.write(session)
    assertEquals(session, SessionStore(kept).read())
  }

  @Test
  fun anEndedSessionStaysEndedAcrossLaunches() = runBlocking {
    store.write(StoredSession("token", "user"))
    store.write(StoredSession("token", "user", ended = true))
    assertEquals(StoredSession("token", "user", ended = true), SessionStore(kept).read())
  }

  @Test
  fun aSessionTheAppCannotReadIsKeptAndNeverWrittenOver() = runBlocking {
    for (unreadable in listOf("not json", """{"shape":"another"}""")) {
      kept.bytes = unreadable.encodeToByteArray()
      assertThrows(KeptUnreadable::class.java) { runBlocking { store.read() } }
      assertThrows(KeptUnreadable::class.java) { runBlocking { store.write(StoredSession("new", "user")) } }
      assertEquals(unreadable, kept.bytes?.decodeToString())
    }
  }

  @Test
  fun aSessionTheAppCannotReadIsForgottenUnread() = runBlocking {
    kept.bytes = "not json".encodeToByteArray()
    store.forgetSession()
    assertEquals(listOf(null, emptyList<String>()), listOf(store.read(), store.leftBehind()))
  }

  @Test
  fun theUsersSwitchesLeftBehindStayUntilEachIsDeletedWhateverTheSessionDoes() = runBlocking {
    store.write(StoredSession("a", "user-a"))
    store.switchTo(StoredSession("b", "user-b"), leaving = "a")
    store.switchTo(StoredSession("c", "user-c"), leaving = "b")
    store.forgetSession()
    assertEquals(listOf(null, listOf("a", "b")), listOf(store.read(), SessionStore(kept).leftBehind()))

    store.write(StoredSession("d", "user-d"))
    store.deleted("a")
    assertEquals(listOf(StoredSession("d", "user-d"), listOf("b")), listOf(store.read(), store.leftBehind()))
  }

  @Test
  fun aStoreOutOfReachForgetsNothing() = runBlocking {
    store.write(StoredSession("token", "user"))
    val before = kept.bytes
    kept.reachable = false
    for (ask in listOf<suspend () -> Any?>({ store.read() }, { store.write(StoredSession("other", "user")) }, { store.forgetSession() })) {
      val thrown = assertThrows(StoreUnreachable::class.java) { runBlocking { ask() } }
      assertFalse(thrown is KeptUnreadable)
    }
    assertArrayEquals(before, kept.bytes)
  }
}
