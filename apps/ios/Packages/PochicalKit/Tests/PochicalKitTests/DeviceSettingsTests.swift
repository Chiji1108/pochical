import Foundation
import PochicalDesign
import Testing

@testable import PochicalKit

@Test func aSettingMissingFromWhatWasKeptTakesItsDefault() throws {
  let kept = Data(#"{"week":{"start":1}}"#.utf8)
  let settings = try JSONDecoder().decode(DeviceSettings.self, from: kept)
  #expect(settings.week.start == 1)
  #expect(settings.week.saturday)
  #expect(settings.week.holiday)
  // A picture names its shifts and tints days off until set otherwise.
  #expect(settings.picture.options == MarkOptions(.picture))
  #expect(settings.picture.options.names)
  #expect(settings.picture.options.offLook(of: "off") == .highlight)
  #expect(settings.picture.dark == nil)
  #expect(settings.shownCalendars == nil)
}

@MainActor @Test func settingsAreKeptAsTheyChange() throws {
  let suite = "test-\(UUID())"
  let store = try #require(UserDefaults(suiteName: suite))
  defer { store.removePersistentDomain(forName: suite) }
  let settings = Settings(store: store)
  #expect(settings.device == DeviceSettings())
  settings.device.week.start = 1
  settings.device.week.saturday = false
  settings.device.shownCalendars = ["", "oshi"]
  #expect(Settings(store: store).device == settings.device)
  #expect(Settings(store: store).device.shownCalendars == ["", "oshi"])
}

/// A device that kept the one calendar it showed, "" among them, shows
/// that one still, and keeps it as a pick of one from then on.
@Test(arguments: ["oshi", ""])
func theOneCalendarShownBeforeIsAPickOfIt(_ id: String) throws {
  let kept = Data(#"{"week":{"start":1},"shownCalendar":"\#(id)"}"#.utf8)
  let settings = try JSONDecoder().decode(DeviceSettings.self, from: kept)
  #expect(settings.shownCalendars == [CalendarID(id)])
  let again = try JSONDecoder().decode(
    DeviceSettings.self, from: JSONEncoder().encode(settings))
  #expect(again == settings)
}

@Test func eachShapeKeepsItsOwnOptions() throws {
  var look = Look()
  #expect(look.options == MarkOptions())
  look.options.names = true
  look.style = .emoji
  #expect(look.options == MarkOptions())
  look.style = .icon
  #expect(look.options.names)
  let kept = Data(#"{"look":{"style":"badge"}}"#.utf8)
  let settings = try JSONDecoder().decode(DeviceSettings.self, from: kept)
  #expect(settings.look.style == .badge)
  #expect(settings.look.fill)
  // Days off start as their mark alone in every shape.
  #expect(settings.look.icon.offLook(of: "off") == .mark)
}

@Test func eachDayOffKeepsItsOwnLook() throws {
  var options = MarkOptions(.picture)
  options.offs["off"] = .blank
  #expect(options.offLook(of: "off") == .blank)
  // One not set yet shows as the shape's own.
  #expect(options.offLook(of: "paid") == .highlight)
  let kept = Data(#"{"look":{"icon":{"off":"mark","offs":{"off":"blank","paid":"highlight"}}}}"#.utf8)
  let settings = try JSONDecoder().decode(DeviceSettings.self, from: kept)
  #expect(settings.look.icon.offLook(of: "off") == .blank)
  #expect(settings.look.icon.offLook(of: "paid") == .highlight)
  #expect(settings.look.icon.offLook(of: "wish") == .mark)
}

@Test func settingADayOffsLookDropsPatternsNoLongerThere() {
  var look = Look()
  look.setOffLook(.blank, of: "gone", offPatterns: ["gone", "off"])
  look.style = .badge
  look.setOffLook(.highlight, of: "off", offPatterns: ["off"])
  #expect(look.badge.offs == ["off": .highlight])
  #expect(look.icon.offs.isEmpty)
}

@Test func aPictureSetsEachDayOffApart() {
  var picture = PictureLook()
  picture.options.setOffLook(.blank, of: "gone", offPatterns: ["gone", "off"])
  picture.options.setOffLook(.blank, of: "off", offPatterns: ["off", "paid"])
  #expect(picture.options.offs == ["off": .blank])
  // Those not set yet are tinted, as the picture starts.
  #expect(picture.options.offLook(of: "paid") == .highlight)
  // Set back as it starts, it is still kept as chosen.
  picture.options.setOffLook(.highlight, of: "off", offPatterns: ["off", "paid"])
  #expect(picture.options.offs == ["off": .highlight])
}

@Test func aThemeNoLongerKnownIsTheAppsOwn() throws {
  let kept = Data(#"{"themeID":"gone"}"#.utf8)
  let settings = try JSONDecoder().decode(DeviceSettings.self, from: kept)
  #expect(settings.theme == .pochical)
  #expect(settings.look.colored)
}

@Test func appearanceFollowsThePhoneUntilSet() throws {
  #expect(DeviceSettings().appearance == .system)
  let kept = Data(#"{"appearance":"dark"}"#.utf8)
  #expect(try JSONDecoder().decode(DeviceSettings.self, from: kept).appearance == .dark)
}

@Test func onlyWhatWasChosenIsKept() throws {
  var settings = DeviceSettings()
  // A choice the same as the default is still a choice.
  settings.week.start = 0
  settings.look.colored = false
  let fields = try JSONDecoder().decode(
    [String: JSONValue].self, from: JSONEncoder().encode(settings))
  #expect(fields["week"] == .object(["start": .number(0)]))
  #expect(fields["period"] == .object([:]))
  #expect(fields["themeID"] == nil)
  #expect(fields["heading"] == .object([:]))
}

@MainActor @Test func settingsKeptBefore170AreReadAsWhatWasChosen() throws {
  let suite = "test-\(UUID())"
  let store = try #require(UserDefaults(suiteName: suite))
  defer { store.removePersistentDomain(forName: suite) }
  // As an app before 1.7.0 kept them: every field, and each shape's off.
  let v1 = Data(
    #"""
    {"week":{"start":1,"sunday":true,"saturday":false,"holiday":true},
     "period":{"start":1},
     "heading":{"english":false,"surprise":true,"sky":"aurora"},
     "look":{"style":"emoji","fill":true,"colored":true,
       "icon":{"names":false,"off":"highlight","offs":{"p1":"blank"}},
       "emoji":{"names":true,"off":"mark","offs":{}},
       "badge":{"names":false,"off":"mark","offs":{}}},
     "themeID":"pochical","appearance":"dark",
     "picture":{"options":{"names":true,"off":"highlight","offs":{}},"dark":true},
     "reminders":[],
     "calendarAdd":{"chosen":{"p1":false},"notes":false,"people":true},
     "deviceCalendar":"cal","calendarReflects":true,"calendarReflectAsked":true}
    """#.utf8)
  store.set(v1, forKey: Settings.storeKeyV1)
  var expected = DeviceSettings()
  expected.week.start = 1
  expected.week.saturday = false
  expected.heading.surprise = true
  expected.heading.sky = "aurora"
  expected.look.style = .emoji
  expected.look.icon.offs = ["p1": .blank]
  expected.look.emoji.names = true
  expected.appearance = .dark
  expected.picture.dark = true
  expected.reminders = []
  // The picks from before calendars are the "" calendar's.
  expected.calendarAdd.calendars = ["": ["p1": false]]
  expected.calendarAdd.people = true
  expected.deviceCalendar = "cal"
  expected.calendarReflects = true
  expected.calendarReflectAsked = true
  let settings = Settings(store: store)
  #expect(settings.device == expected)
  #expect(DeviceSettings.kept(store: store) == expected)
  // Once changed they are kept under the new name, the old left as it was.
  settings.device.week.holiday = false
  expected.week.holiday = false
  #expect(DeviceSettings.kept(store: store) == expected)
  #expect(store.data(forKey: Settings.storeKeyV1) == v1)
}
