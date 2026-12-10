import PochicalDesign
import PochicalKit
import SQLiteData
import SwiftUI
import SwiftUINavigation

// Changing a calendar's owner (持ち主を変える; spec/calendar.md, Changing
// its owner): its rows in カレンダーの設定, what will change, said before it
// does, the chat's card, and the new owners picked as one leaves a group or
// deletes their account.

// MARK: In カレンダーの設定

/// 持ち主を変える, while there is someone to change it to: who, then what
/// will change, on a sheet that goes back to the settings.
struct OwnerChangeSection: View {
  @Environment(\.say) private var say
  let calendar: KeptCalendar
  @Fetch private var people: [GroupMemberRow]
  @State private var picking = false

  init(calendar: KeptCalendar) {
    self.calendar = calendar
    _people = Fetch(wrappedValue: [], NewOwnersRequest(calendar.id))
  }

  var body: some View {
    if !people.isEmpty {
      Section {
        Button("持ち主を変える") { picking = true }
      }
      .settingsRows()
      .sheet(isPresented: $picking) {
        NewOwnerSheet(calendar: calendar, people: people) { said in
          if let said { say(said) }
        }
      }
    }
  }
}

/// 新しい持ち主: the people it may go to, each opening what will change.
private struct NewOwnerSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.meID) private var meID
  let calendar: KeptCalendar
  let people: [GroupMemberRow]
  let onDone: (String?) -> Void
  @State private var changing = false

  var body: some View {
    NavigationStack {
      List(people, id: \.userID) { person in
        NavigationLink {
          OwnerChangePage(
            change: OwnerChange(
              step: .offer, groupID: person.groupID, calendarID: calendar.id.id,
              calendarName: calendar.name, fromUserID: meID ?? "", toUserID: person.userID),
            changing: $changing
          ) { said in
            dismiss()
            onDone(said)
          }
        } label: {
          MemberLabel(member: person)
        }
        .settingsRows()
      }
      .settingsList()
      .navigationTitle("新しい持ち主")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
        }
      }
    }
  }
}

/// 持ち主になりたい, in the settings of someone else's calendar: asked for in
/// the chat of the group it is edited in.
struct AskToOwnButton: View {
  @Environment(\.groupCalls) private var groupCalls
  @Environment(\.meID) private var meID
  @Environment(\.say) private var say
  let calendarID: String
  let owner: CalendarOwner
  @State private var asking = false
  @State private var failure: CallFailure?

  var body: some View {
    Button {
      ask()
    } label: {
      HStack {
        NotedName(name: "持ち主になりたい", note: "\(owner.name)に、持ち主を変えてほしいと伝えます")
        Spacer()
        if asking { ProgressView() }
      }
    }
    .disabled(asking || meID == nil)
    .callFailureAlert($failure)
  }

  private func ask() {
    guard let meID else { return }
    asking = true
    Task {
      defer { asking = false }
      do {
        try await groupCalls.proposeOwner(
          meID, of: calendarID, ownedBy: owner.userID, in: owner.groupID)
        say("全体チャットで返事を待っています")
      } catch {
        failure = .ownerUnchanged(error, becoming: nil)
      }
    }
  }
}

/// A member by their face and name, in a row.
struct MemberLabel: View {
  let member: GroupMemberRow

  var body: some View {
    Label {
      Text(member.shownName).lineLimit(1)
    } icon: {
      MemberAvatar(
        name: member.shownName, photoID: member.photoID, shelf: .group(member.groupID),
        size: 28, userID: member.userID)
    }
  }
}

// MARK: What will change

/// A change of a calendar's owner about to be made, and the person's part
/// in it.
struct OwnerChange: Hashable, Identifiable {
  enum Step: Hashable {
    /// The owner offers it to someone.
    case offer
    /// The owner gives it to the one who asked, by the card at `seq`.
    case give(seq: Int64)
    /// The one offered it takes it, by the card at `seq`.
    case receive(seq: Int64)
  }

  let step: Step
  /// The group whose chat it is said in.
  let groupID: String
  let calendarID: String
  let calendarName: String
  let fromUserID: String
  let toUserID: String

  var id: Self { self }
}

/// What will change, said before it does: whose the calendar will be, who
/// will edit it in each group the two are both in, and the button that does
/// it. Called back once done, with what to say of it.
struct OwnerChangePage: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.groupCalls) private var groupCalls
  @Dependency(\.defaultDatabase) private var database
  let change: OwnerChange
  /// While it is being made, and the page stays to say how it went.
  @Binding var changing: Bool
  let onDone: (String?) -> Void
  @FetchAll private var members: [GroupMemberRow]
  @FetchAll(GroupRow.order(by: \.joinedAtMs)) private var groups
  @Fetch private var editors: [EditorsAfterRequest.Editors]
  @State private var failure: CallFailure?

  init(change: OwnerChange, changing: Binding<Bool>, onDone: @escaping (String?) -> Void) {
    self.change = change
    _changing = changing
    self.onDone = onDone
    _members = FetchAll(GroupMemberRow.inGroup(change.groupID))
    _editors = Fetch(
      wrappedValue: [],
      EditorsAfterRequest(
        calendarID: change.calendarID, from: change.fromUserID, to: change.toUserID))
  }

  private var receives: Bool {
    if case .receive = change.step { true } else { false }
  }

  private func name(_ userID: String) -> String { memberName(userID, in: members.shownNames) }

  var body: some View {
    List {
      Section {
        Text(
          receives
            ? "「\(change.calendarName)」の持ち主になります。"
            : "持ち主を\(name(change.toUserID))に変えます。"
        )
        .font(.title3.weight(.bold))
        .foregroundStyle(colors.textPrimary)
        .settingsTextOnPage()
      }
      Section {
        ForEach(editors) { editors in
          LabeledContent {
            Text(
              editors.isEveryone
                ? "みんな" : editors.people.map(\.shownName).joined(separator: "、"))
          } label: {
            Label {
              Text(editors.group.name)
            } icon: {
              GroupMarkBadge(mark: editors.group.mark, shelf: .group(editors.group.id))
            }
          }
        }
      } header: {
        if !editors.isEmpty { Text("編集できる人") }
      } footer: {
        Text(note)
      }
      .settingsRows()
      Section {
        Button(action: make) {
          Group {
            if changing {
              ProgressView()
            } else {
              Text(receives ? "受け取る" : "持ち主を変える")
            }
          }
          .frame(maxWidth: .infinity)
        }
        .mainButton()
        .disabled(changing)
        .settingsOnPage()
      }
    }
    .settingsList()
    .navigationTitle(receives ? "受け取る" : "持ち主を変える")
    .navigationBarTitleDisplayMode(.inline)
    .interactiveDismissDisabled(changing)
    .navigationBarBackButtonHidden(changing)
    .callFailureAlert($failure)
    // Who edits it in the other groups the two are in comes by their
    // sockets too.
    .holdsSockets(of: groups.map(\.id))
  }

  private var note: String {
    let stays = "\(name(change.fromUserID))は編集できる人として残ります（新しい持ち主が外せます）。"
    return switch change.step {
    case .offer: stays + "全体チャットにカードが出て、相手が受け取ると持ち主が変わります。"
    case .give: stays
    case .receive: "編集できる人は、持ち主になってから変えられます。"
    }
  }

  private func make() {
    changing = true
    Task {
      defer { changing = false }
      do {
        onDone(try await made())
      } catch {
        failure = .ownerUnchanged(error, becoming: receives ? nil : name(change.toUserID))
      }
    }
  }

  /// Makes the change, and what to say once it is.
  private func made() async throws -> String? {
    switch change.step {
    case .offer:
      try await groupCalls.proposeOwner(
        change.toUserID, of: change.calendarID, ownedBy: change.fromUserID, in: change.groupID)
      return "全体チャットで受け取りを待っています"
    case .give(let seq):
      try await groupCalls.answerOwnerChange(seq, in: change.groupID, confirmed: true)
      return nil
    case .receive(let seq):
      // Read before it, as the calendar comes with its days.
      let held = try await database.read { try Holdings.onDevice(in: $0) }
      try await groupCalls.answerOwnerChange(seq, in: change.groupID, confirmed: true)
      // Each widget reads the calendar picked for it, until then one the
      // person never entered anything in.
      return held.shiftDays == 0 && !held.repeating
        ? "ウィジェットに出すときは、ウィジェットの編集で「\(change.calendarName)」を選んでください"
        : "「\(change.calendarName)」の持ち主になりました"
    }
  }
}

/// What will change, opened from the chat's card.
struct OwnerChangeSheet: View {
  @Environment(\.dismiss) private var dismiss
  let change: OwnerChange
  let onDone: (String?) -> Void
  @State private var changing = false

  var body: some View {
    NavigationStack {
      OwnerChangePage(change: change, changing: $changing) { said in
        dismiss()
        onDone(said)
      }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
            .disabled(changing)
        }
      }
    }
  }
}

// MARK: The chat's card

/// The chat's card of a calendar's owner changing, while it waits
/// (spec/chat.md, Changing a calendar's owner): its words, with what it has
/// for the person under them.
struct OwnerChangeCard: View {
  @Environment(\.themeColors) private var colors
  let words: String
  let part: LineNotice.OwnerChange.Part
  /// 受け取る and 持ち主を変える, which open what will change.
  let onConfirm: () -> Void
  let onCancel: () -> Void

  var body: some View {
    VStack(spacing: 12) {
      Text(words)
        .font(.subheadline)
        .foregroundStyle(colors.textPrimary)
        .multilineTextAlignment(.center)
      switch part {
      case .receive:
        Button("受け取る", action: onConfirm).mainButton(.regular)
      case .give:
        Button("持ち主を変える", action: onConfirm).mainButton(.regular)
      case .cancel:
        Button("取り消す", action: onCancel).quietButton()
      case .waits(let words):
        Text(words)
          .font(.footnote)
          .foregroundStyle(colors.textTertiary)
      }
    }
    .padding(16)
    .background(colors.backgroundCard, in: .rect(cornerRadius: Radius.lg))
    .overlay {
      RoundedRectangle(cornerRadius: Radius.lg).strokeBorder(colors.borderDefault)
    }
    .frame(maxWidth: .infinity)
    .padding(.horizontal, 24)
    .padding(.vertical, 8)
  }
}

// MARK: Leaving

/// The new owners of the person's calendars others edit, as they leave a
/// group or delete their account (spec/calendar.md, Changing its owner,
/// Leaving): each starts at 変えない, and all but one of the person's
/// calendars may change, as an account always keeps one.
struct LeavingCalendarsSheet: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.dismiss) private var dismiss
  let leaving: LeavingCalendarsRequest.Asked
  /// What becomes of those not changed.
  let note: String
  /// What the person is doing: グループから抜ける, アカウントを削除.
  let action: String
  let onGo: ([CalendarPass]) -> Void
  @State private var picked: [CalendarID: String] = [:]

  /// Those picked who may still be: someone may go meanwhile.
  private var passes: [CalendarPass] {
    leaving.calendars.compactMap { each in
      each.people.first { $0.userID == picked[each.id] }.map { CalendarPass(each.id, to: $0) }
    }
  }

  var body: some View {
    let passes = passes
    let isMost = passes.count >= leaving.most
    NavigationStack {
      List {
        Section {
          Text("あなたが持ち主のカレンダーがあります")
            .font(.title3.weight(.bold))
            .foregroundStyle(colors.textPrimary)
            .settingsTextOnPage()
        }
        Section {
          ForEach(leaving.calendars) { each in
            let pass = passes.first { $0.calendarID == each.id }
            Picker(
              each.calendar.name,
              selection: Binding(get: { pass?.toUserID }, set: { picked[each.id] = $0 })
            ) {
              Text("変えない").tag(nil as String?)
              ForEach(each.people, id: \.userID) { person in
                Text(person.shownName).tag(person.userID as String?)
                  .selectionDisabled(isMost && pass == nil)
              }
            }
          }
        } header: {
          Text("新しい持ち主")
        } footer: {
          VStack(alignment: .leading, spacing: 8) {
            if isMost, passes.count < leaving.calendars.count {
              Text("カレンダーを1つは残すため、これ以上は変えられません。")
            }
            Text(note)
          }
        }
        .settingsRows()
        Section {
          Button(role: .destructive) {
            onGo(passes)
            dismiss()
          } label: {
            Text(action).frame(maxWidth: .infinity)
          }
        }
        .settingsRows()
      }
      .settingsList()
      .navigationTitle(action)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
        }
      }
    }
  }
}

// MARK: Failures

/// A call the server did not take, as an alert says it: what did not
/// happen, and to try again unless that changes nothing.
struct CallFailure: Hashable {
  let title: String
  var triesAgain = true

  /// Why a calendar's owner did not change: `becoming` who was to be it,
  /// nil for the person.
  static func ownerUnchanged(_ error: any Error, becoming name: String?) -> CallFailure {
    if isOwnersLastCalendar(error) {
      return CallFailure(title: "持ち主のカレンダーを1つは残すため、持ち主を変えられませんでした", triesAgain: false)
    }
    guard newOwnerIsFull(error) else { return CallFailure(title: "持ち主を変えられませんでした") }
    return CallFailure(
      title: name.map { "\($0)のカレンダーがいっぱいで、持ち主を変えられませんでした" }
        ?? "自分のカレンダーがいっぱいで、持ち主になれませんでした",
      triesAgain: false)
  }
}

extension View {
  func callFailureAlert(_ failure: Binding<CallFailure?>) -> some View {
    alert(
      failure.wrappedValue?.title ?? "", isPresented: Binding(failure),
      presenting: failure.wrappedValue
    ) { _ in
      Button("OK", role: .cancel) {}
    } message: { failure in
      if failure.triesAgain { Text("通信できる場所で、もう一度お試しください。") }
    }
  }
}
