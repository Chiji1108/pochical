import AppIntents
import GRDB
import PochicalKit

// Who 次の休み and これから are set to (spec/widgets.md, 次の休み with
// someone or a group; これから with someone), from each of the person's
// groups under the group's name, kept as the group and the member in it.
// Built into the app as well as the widgets, for the shortcuts' カレンダー
// and 次の休み's 一緒に休む人 (Shortcuts and controls).

/// Someone, or with 次の休み a whole group, as a widget's editing lists
/// them.
nonisolated struct CompanionEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "一緒に休む人"
  static let defaultQuery = CompanionQuery()

  /// WidgetChoice's id: g:{group} or m:{group}:{user}.
  let id: String
  let name: String
  /// The group they were picked under, as a second line.
  let groupName: String

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)", subtitle: "\(groupName)")
  }
}

/// Someone in one of the person's groups, as これから's editing lists them.
nonisolated struct MemberEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "一緒に見る人"
  static let defaultQuery = MemberQuery()

  let id: String
  let name: String
  let groupName: String

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)", subtitle: "\(groupName)")
  }
}

/// The person's groups and who is in each, as the database holds them.
private nonisolated func choiceGroups() -> [WidgetChoiceGroup] {
  (try? readWidgetDatabase { try widgetChoices(me: widgetMeID(), in: $0) }) ?? []
}

nonisolated struct CompanionQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [CompanionEntity] {
    let all = choiceGroups().flatMap(Self.entities)
    return identifiers.compactMap { id in all.first { $0.id == id } }
  }

  /// Each group under its name: the group itself (みんな休み), then its
  /// members.
  func suggestedEntities() async throws -> IntentItemCollection<CompanionEntity> {
    IntentItemCollection(
      sections: choiceGroups().map { choice in
        IntentItemSection(
          "\(choice.group.name)", items: Self.entities(choice).map { IntentItem($0) })
      })
  }

  private static func entities(_ choice: WidgetChoiceGroup) -> [CompanionEntity] {
    let group = choice.group
    let whole = CompanionEntity(
      id: WidgetChoice.group(group.id).id, name: "みんな休み", groupName: group.name)
    return [whole]
      + choice.members.map {
        CompanionEntity(
          id: WidgetChoice.member(groupID: group.id, userID: $0.userID).id, name: $0.shownName,
          groupName: group.name)
      }
  }
}

nonisolated struct MemberQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [MemberEntity] {
    let all = choiceGroups().flatMap(Self.entities)
    return identifiers.compactMap { id in all.first { $0.id == id } }
  }

  func suggestedEntities() async throws -> IntentItemCollection<MemberEntity> {
    IntentItemCollection(
      sections: choiceGroups().map { choice in
        IntentItemSection(
          "\(choice.group.name)", items: Self.entities(choice).map { IntentItem($0) })
      })
  }

  private static func entities(_ choice: WidgetChoiceGroup) -> [MemberEntity] {
    choice.members.map {
      MemberEntity(
        id: WidgetChoice.member(groupID: choice.group.id, userID: $0.userID).id,
        name: $0.shownName, groupName: choice.group.name)
    }
  }
}

/// One of the person's calendars, as the editing of a widget, a control or
/// a shortcut lists them (spec/widgets.md, カレンダー; spec/shortcuts.md).
nonisolated struct CalendarEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "カレンダー"
  static let defaultQuery = CalendarQuery()

  /// The calendar's id, one of the person's own.
  let id: String
  let name: String

  var calendarID: CalendarID { CalendarID(id) }

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)")
  }
}

/// The person's calendars in their order, as the database holds them.
nonisolated struct CalendarQuery: EntityQuery {
  private static func all() -> [CalendarEntity] {
    let kept = (try? readWidgetDatabase { try OwnValues.calendars(in: $0) }) ?? []
    return kept.map { CalendarEntity(id: $0.id.id, name: $0.name) }
  }

  func entities(for identifiers: [String]) async throws -> [CalendarEntity] {
    let all = Self.all()
    return identifiers.compactMap { id in all.first { $0.id == id } }
  }

  func suggestedEntities() async throws -> [CalendarEntity] {
    Self.all()
  }
}
