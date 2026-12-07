// Code generated from design/ by `mise run gen`. Do not edit.

import SwiftUI

/// A テーマ in the style settings, by the id that is saved.
public enum Theme: String, CaseIterable, Sendable {
  case pochical
  case zen
  case sumi
  case milktea
  case matcha
  case cocoa
  case soda
  case sakura
  case sumire
  case kissa
  case tsukiyo
  case kokuban

  public var name: String {
    switch self {
    case .pochical: "ポチカル"
    case .zen: "禅"
    case .sumi: "墨"
    case .milktea: "ミルクティー"
    case .matcha: "抹茶"
    case .cocoa: "ココア"
    case .soda: "ソーダ"
    case .sakura: "さくら"
    case .sumire: "すみれ"
    case .kissa: "喫茶"
    case .tsukiyo: "月夜"
    case .kokuban: "黒板"
    }
  }

  /// Drawn dark whatever 外観 says.
  public var isAlwaysDark: Bool {
    switch self {
    case .pochical: false
    case .zen: false
    case .sumi: false
    case .milktea: false
    case .matcha: false
    case .cocoa: false
    case .soda: false
    case .sakura: false
    case .sumire: false
    case .kissa: true
    case .tsukiyo: true
    case .kokuban: true
    }
  }

  public func colors(_ scheme: ColorScheme) -> ThemeColors {
    let dark = scheme == .dark
    return switch self {
    case .pochical: dark ? .pochicalDark : .pochicalLight
    case .zen: dark ? .zenDark : .zenLight
    case .sumi: dark ? .sumiDark : .sumiLight
    case .milktea: dark ? .milkteaDark : .milkteaLight
    case .matcha: dark ? .matchaDark : .matchaLight
    case .cocoa: dark ? .cocoaDark : .cocoaLight
    case .soda: dark ? .sodaDark : .sodaLight
    case .sakura: dark ? .sakuraDark : .sakuraLight
    case .sumire: dark ? .sumireDark : .sumireLight
    case .kissa: .kissaDark
    case .tsukiyo: .tsukiyoDark
    case .kokuban: .kokubanDark
    }
  }
}

/// A shift color as a テーマ draws it: `color` for the mark and its
/// words, `tint` for the ground behind it, and `noteOnTint` for a
/// memo's stroke on that ground, a step deeper so it stays in sight.
public struct MarkColor: Equatable, Sendable {
  public let name: String
  public let color: Color
  public let tint: Color
  public let noteOnTint: Color
}

/// Every color role a screen reads, for one テーマ in light or dark.
public struct ThemeColors: Equatable, Sendable {
  public let backgroundBase: Color
  public let backgroundCard: Color
  public let backgroundElevated: Color
  public let fillQuaternary: Color
  public let fillTertiary: Color
  public let fillSecondary: Color
  public let fillPrimary: Color
  public let textPrimary: Color
  public let textSecondary: Color
  public let textTertiary: Color
  public let textQuaternary: Color
  public let textDisabled: Color
  public let borderDefault: Color
  public let separator: Color
  public let borderStrong: Color
  public let calendarHoliday: Color
  public let calendarSaturday: Color
  public let dangerDefault: Color
  public let dangerFill: Color
  public let dangerOnFill: Color
  public let inverseBackground: Color
  public let inverseText: Color
  public let controlKnob: Color
  public let homeIndicator: Color
  public let scrim: Color
  public let shadowSmall: Color
  public let shadowMedium: Color
  public let shadowLarge: Color
  public let mediaBackground: Color
  public let mediaText: Color
  public let mediaTextSecondary: Color
  public let mediaFill: Color
  public let mediaFillFaint: Color
  public let mediaDim: Color
  public let mediaShade: Color
  public let mediaWarning: Color
  public let accentDefault: Color
  public let accentFill: Color
  public let accentOnFill: Color
  public let accentFocus: Color
  public let accentBorder: Color
  public let accentContainer: Color
  public let accentSwitch: Color
  public let calendarOffTint: Color
  public let calendarNoteMarker: Color
  /// The shift colors in picker order; the first is the テーマ's own.
  public let marks: [MarkColor]
}

extension ThemeColors {
  static let pochicalLight = ThemeColors(
    backgroundBase: Color(hex: 0xFFFFFF),
    backgroundCard: Color(hex: 0xFFFFFF),
    backgroundElevated: Color(hex: 0xFFFFFF),
    fillQuaternary: Color(hex: 0xF5F7F4),
    fillTertiary: Color(hex: 0xEEF2ED),
    fillSecondary: Color(hex: 0xE4E9E3),
    fillPrimary: Color(hex: 0xD2DAD1),
    textPrimary: Color(hex: 0x30332F),
    textSecondary: Color(hex: 0x555E53),
    textTertiary: Color(hex: 0x71796F),
    textQuaternary: Color(hex: 0x899087),
    textDisabled: Color(hex: 0xB7BFB6),
    borderDefault: Color(hex: 0xDEE4DD),
    separator: Color(hex: 0xEAEFE9),
    borderStrong: Color(hex: 0xB6C3B4),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x30332F),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x353A34),
    scrim: Color(hex: 0x30332F, alpha: 0x35),
    shadowSmall: Color(hex: 0x30332F, alpha: 0x14),
    shadowMedium: Color(hex: 0x30332F, alpha: 0x1F),
    shadowLarge: Color(hex: 0x30332F, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x496444),
    accentFill: Color(hex: 0x496444),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0x6A8365),
    accentBorder: Color(hex: 0xA2B49E),
    accentContainer: Color(hex: 0xEEF3ED),
    accentSwitch: Color(hex: 0x496444),
    calendarOffTint: Color(hex: 0xE1E9DF),
    calendarNoteMarker: Color(hex: 0xD1DDCE),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x496444), tint: Color(hex: 0xE1E9DF), noteOnTint: Color(hex: 0xBFCEBC)),
      MarkColor(name: "からし", color: Color(hex: 0x8A6D1A), tint: Color(hex: 0xF3EAD0), noteOnTint: Color(hex: 0xDDCC9B)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x95602E), tint: Color(hex: 0xF5E4D2), noteOnTint: Color(hex: 0xE3C4A2)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x93503A), tint: Color(hex: 0xF3DFD6), noteOnTint: Color(hex: 0xE2BEAD)),
      MarkColor(name: "赤", color: Color(hex: 0x9B3F35), tint: Color(hex: 0xF4DCD8), noteOnTint: Color(hex: 0xE5B9B2)),
      MarkColor(name: "ローズ", color: Color(hex: 0x8D4A5A), tint: Color(hex: 0xF2E0E4), noteOnTint: Color(hex: 0xDFBEC6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x75497A), tint: Color(hex: 0xEEE1EF), noteOnTint: Color(hex: 0xD7BFD9)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5F4F86), tint: Color(hex: 0xE8E2F0), noteOnTint: Color(hex: 0xCDC2DC)),
      MarkColor(name: "藍", color: Color(hex: 0x4A5388), tint: Color(hex: 0xE3E6F2), noteOnTint: Color(hex: 0xC3C8DE)),
      MarkColor(name: "紺", color: Color(hex: 0x3D4A73), tint: Color(hex: 0xDDE2EE), noteOnTint: Color(hex: 0xBCC5DB)),
      MarkColor(name: "青緑", color: Color(hex: 0x36706C), tint: Color(hex: 0xDCEBEA), noteOnTint: Color(hex: 0xB4D1CF)),
      MarkColor(name: "グレー", color: Color(hex: 0x56636D), tint: Color(hex: 0xE3E7EA), noteOnTint: Color(hex: 0xC3CAD0)),
    ]
  )

  static let pochicalDark = ThemeColors(
    backgroundBase: Color(hex: 0x131513),
    backgroundCard: Color(hex: 0x242824),
    backgroundElevated: Color(hex: 0x1D201D),
    fillQuaternary: Color(hex: 0x181C17),
    fillTertiary: Color(hex: 0x1C201C),
    fillSecondary: Color(hex: 0x363B36),
    fillPrimary: Color(hex: 0x3E423E),
    textPrimary: Color(hex: 0xF1F4F0),
    textSecondary: Color(hex: 0xC9CFC8),
    textTertiary: Color(hex: 0xADB3AB),
    textQuaternary: Color(hex: 0x979D96),
    textDisabled: Color(hex: 0x555954),
    borderDefault: Color(hex: 0x343833),
    separator: Color(hex: 0x292D29),
    borderStrong: Color(hex: 0x525851),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xF1F4F0),
    inverseText: Color(hex: 0x131513),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xE2E6E1),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xA4C19F),
    accentFill: Color(hex: 0xA4C19F),
    accentOnFill: Color(hex: 0x20291F),
    accentFocus: Color(hex: 0x8FA68A),
    accentBorder: Color(hex: 0x697A66),
    accentContainer: Color(hex: 0x2B312A),
    accentSwitch: Color(hex: 0xA4C19F),
    calendarOffTint: Color(hex: 0x2A3528),
    calendarNoteMarker: Color(hex: 0x374235),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xA4C19F), tint: Color(hex: 0x2A3528), noteOnTint: Color(hex: 0x42503F)),
      MarkColor(name: "からし", color: Color(hex: 0xD6BB77), tint: Color(hex: 0x3A3118), noteOnTint: Color(hex: 0x574B2A)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xE6B285), tint: Color(hex: 0x402D1C), noteOnTint: Color(hex: 0x5F462F)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xEFAB95), tint: Color(hex: 0x442A23), noteOnTint: Color(hex: 0x654238)),
      MarkColor(name: "赤", color: Color(hex: 0xFEA194), tint: Color(hex: 0x432A26), noteOnTint: Color(hex: 0x63423C)),
      MarkColor(name: "ローズ", color: Color(hex: 0xEDA8B6), tint: Color(hex: 0x43292E), noteOnTint: Color(hex: 0x634047)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD8ACDD), tint: Color(hex: 0x3B2B3D), noteOnTint: Color(hex: 0x58435B)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC2B4EC), tint: Color(hex: 0x332E44), noteOnTint: Color(hex: 0x4E4764)),
      MarkColor(name: "藍", color: Color(hex: 0xAFBAF1), tint: Color(hex: 0x2C3046), noteOnTint: Color(hex: 0x444A67)),
      MarkColor(name: "紺", color: Color(hex: 0xC0D0FC), tint: Color(hex: 0x2C3142), noteOnTint: Color(hex: 0x444B62)),
      MarkColor(name: "青緑", color: Color(hex: 0x95CAC5), tint: Color(hex: 0x213635), noteOnTint: Color(hex: 0x365250)),
      MarkColor(name: "グレー", color: Color(hex: 0xB3C0CA), tint: Color(hex: 0x2E3237), noteOnTint: Color(hex: 0x474C53)),
    ]
  )

  static let zenLight = ThemeColors(
    backgroundBase: Color(hex: 0xFEFDF9),
    backgroundCard: Color(hex: 0xFEFDF9),
    backgroundElevated: Color(hex: 0xFEFDF9),
    fillQuaternary: Color(hex: 0xF8F6F2),
    fillTertiary: Color(hex: 0xF2F0EB),
    fillSecondary: Color(hex: 0xEAE7DF),
    fillPrimary: Color(hex: 0xDBD7CC),
    textPrimary: Color(hex: 0x34322D),
    textSecondary: Color(hex: 0x605B4C),
    textTertiary: Color(hex: 0x7B7669),
    textQuaternary: Color(hex: 0x928E82),
    textDisabled: Color(hex: 0xC0BCB0),
    borderDefault: Color(hex: 0xE5E1D9),
    separator: Color(hex: 0xEFEDE6),
    borderStrong: Color(hex: 0xC5BEAB),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x34322D),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x3B3830),
    scrim: Color(hex: 0x34322D, alpha: 0x35),
    shadowSmall: Color(hex: 0x34322D, alpha: 0x14),
    shadowMedium: Color(hex: 0x34322D, alpha: 0x1F),
    shadowLarge: Color(hex: 0x34322D, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x5B6851),
    accentFill: Color(hex: 0x5B6851),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0x7B8872),
    accentBorder: Color(hex: 0xA8B2A1),
    accentContainer: Color(hex: 0xF0F2EE),
    accentSwitch: Color(hex: 0x5B6851),
    calendarOffTint: Color(hex: 0xE3E8E0),
    calendarNoteMarker: Color(hex: 0xD4DCCF),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x5B6851), tint: Color(hex: 0xE3E8E0), noteOnTint: Color(hex: 0xC3CCBD)),
      MarkColor(name: "からし", color: Color(hex: 0x846F39), tint: Color(hex: 0xF1EAD7), noteOnTint: Color(hex: 0xD9CCA8)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x8C6441), tint: Color(hex: 0xF2E5D7), noteOnTint: Color(hex: 0xDEC6AB)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x895646), tint: Color(hex: 0xEFE0D9), noteOnTint: Color(hex: 0xDBC0B3)),
      MarkColor(name: "赤", color: Color(hex: 0x8E4A41), tint: Color(hex: 0xF0DEDB), noteOnTint: Color(hex: 0xDEBDB7)),
      MarkColor(name: "ローズ", color: Color(hex: 0x83515C), tint: Color(hex: 0xEFE1E4), noteOnTint: Color(hex: 0xDAC0C6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x6F4F73), tint: Color(hex: 0xECE2ED), noteOnTint: Color(hex: 0xD4C1D6)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5E527B), tint: Color(hex: 0xE7E3ED), noteOnTint: Color(hex: 0xCBC4D6)),
      MarkColor(name: "藍", color: Color(hex: 0x4D557C), tint: Color(hex: 0xE4E6EF), noteOnTint: Color(hex: 0xC5C8D9)),
      MarkColor(name: "紺", color: Color(hex: 0x414B6A), tint: Color(hex: 0xDEE2EB), noteOnTint: Color(hex: 0xBDC5D5)),
      MarkColor(name: "青緑", color: Color(hex: 0x456D6A), tint: Color(hex: 0xDFEAE9), noteOnTint: Color(hex: 0xBACFCD)),
      MarkColor(name: "グレー", color: Color(hex: 0x59636A), tint: Color(hex: 0xE4E7E9), noteOnTint: Color(hex: 0xC5CACE)),
    ]
  )

  static let zenDark = ThemeColors(
    backgroundBase: Color(hex: 0x151412),
    backgroundCard: Color(hex: 0x292721),
    backgroundElevated: Color(hex: 0x211F1B),
    fillQuaternary: Color(hex: 0x1D1A14),
    fillTertiary: Color(hex: 0x211F19),
    fillSecondary: Color(hex: 0x3C3932),
    fillPrimary: Color(hex: 0x43413B),
    textPrimary: Color(hex: 0xF5F3EE),
    textSecondary: Color(hex: 0xD0CDC5),
    textTertiary: Color(hex: 0xB4B1A7),
    textQuaternary: Color(hex: 0x9E9B92),
    textDisabled: Color(hex: 0x5A5851),
    borderDefault: Color(hex: 0x393630),
    separator: Color(hex: 0x2E2C26),
    borderStrong: Color(hex: 0x59564E),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xF5F3EE),
    inverseText: Color(hex: 0x151412),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xE7E5DE),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xAEBDA4),
    accentFill: Color(hex: 0xAEBDA4),
    accentOnFill: Color(hex: 0x242820),
    accentFocus: Color(hex: 0x97A38F),
    accentBorder: Color(hex: 0x6F7869),
    accentContainer: Color(hex: 0x2D302B),
    accentSwitch: Color(hex: 0xAEBDA4),
    calendarOffTint: Color(hex: 0x2E342A),
    calendarNoteMarker: Color(hex: 0x3B4136),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xAEBDA4), tint: Color(hex: 0x2E342A), noteOnTint: Color(hex: 0x474F42)),
      MarkColor(name: "からし", color: Color(hex: 0xD0BC8B), tint: Color(hex: 0x38311F), noteOnTint: Color(hex: 0x544B33)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xDCB594), tint: Color(hex: 0x3D2E22), noteOnTint: Color(hex: 0x5B4737)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xE4B0A0), tint: Color(hex: 0x402C27), noteOnTint: Color(hex: 0x5F443E)),
      MarkColor(name: "赤", color: Color(hex: 0xEFA99F), tint: Color(hex: 0x3F2C29), noteOnTint: Color(hex: 0x5E4440)),
      MarkColor(name: "ローズ", color: Color(hex: 0xE2AEB8), tint: Color(hex: 0x3F2B2F), noteOnTint: Color(hex: 0x5E4348)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD2B1D5), tint: Color(hex: 0x392D3A), noteOnTint: Color(hex: 0x564657)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC1B7E1), tint: Color(hex: 0x332F40), noteOnTint: Color(hex: 0x4E485F)),
      MarkColor(name: "藍", color: Color(hex: 0xB2BBE4), tint: Color(hex: 0x2D3141), noteOnTint: Color(hex: 0x464B60)),
      MarkColor(name: "紺", color: Color(hex: 0xC4D0F1), tint: Color(hex: 0x2D313E), noteOnTint: Color(hex: 0x464B5C)),
      MarkColor(name: "青緑", color: Color(hex: 0xA0C7C3), tint: Color(hex: 0x263534), noteOnTint: Color(hex: 0x3C504F)),
      MarkColor(name: "グレー", color: Color(hex: 0xB6BFC7), tint: Color(hex: 0x2F3236), noteOnTint: Color(hex: 0x484C52)),
    ]
  )

  static let sumiLight = ThemeColors(
    backgroundBase: Color(hex: 0xFFFFFF),
    backgroundCard: Color(hex: 0xFFFFFF),
    backgroundElevated: Color(hex: 0xFFFFFF),
    fillQuaternary: Color(hex: 0xF6F7F6),
    fillTertiary: Color(hex: 0xF0F1EF),
    fillSecondary: Color(hex: 0xE6E7E6),
    fillPrimary: Color(hex: 0xD6D8D5),
    textPrimary: Color(hex: 0x313231),
    textSecondary: Color(hex: 0x595C58),
    textTertiary: Color(hex: 0x757774),
    textQuaternary: Color(hex: 0x8C8E8C),
    textDisabled: Color(hex: 0xBBBDBA),
    borderDefault: Color(hex: 0xE0E2E0),
    separator: Color(hex: 0xECEDEC),
    borderStrong: Color(hex: 0xBCC0BB),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x313231),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x373937),
    scrim: Color(hex: 0x313231, alpha: 0x35),
    shadowSmall: Color(hex: 0x313231, alpha: 0x14),
    shadowMedium: Color(hex: 0x313231, alpha: 0x1F),
    shadowLarge: Color(hex: 0x313231, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x3C3F3B),
    accentFill: Color(hex: 0x3C3F3B),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0x5A5D59),
    accentBorder: Color(hex: 0xACAFAC),
    accentContainer: Color(hex: 0xF1F1F0),
    accentSwitch: Color(hex: 0x3C3F3B),
    calendarOffTint: Color(hex: 0xE5E6E5),
    calendarNoteMarker: Color(hex: 0xD8D9D8),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x3C3F3B), tint: Color(hex: 0xE5E6E5), noteOnTint: Color(hex: 0xC7C9C7)),
      MarkColor(name: "からし", color: Color(hex: 0x8A6D1A), tint: Color(hex: 0xF3EAD0), noteOnTint: Color(hex: 0xDDCC9B)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x95602E), tint: Color(hex: 0xF5E4D2), noteOnTint: Color(hex: 0xE3C4A2)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x93503A), tint: Color(hex: 0xF3DFD6), noteOnTint: Color(hex: 0xE2BEAD)),
      MarkColor(name: "赤", color: Color(hex: 0x9B3F35), tint: Color(hex: 0xF4DCD8), noteOnTint: Color(hex: 0xE5B9B2)),
      MarkColor(name: "ローズ", color: Color(hex: 0x8D4A5A), tint: Color(hex: 0xF2E0E4), noteOnTint: Color(hex: 0xDFBEC6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x75497A), tint: Color(hex: 0xEEE1EF), noteOnTint: Color(hex: 0xD7BFD9)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5F4F86), tint: Color(hex: 0xE8E2F0), noteOnTint: Color(hex: 0xCDC2DC)),
      MarkColor(name: "藍", color: Color(hex: 0x4A5388), tint: Color(hex: 0xE3E6F2), noteOnTint: Color(hex: 0xC3C8DE)),
      MarkColor(name: "紺", color: Color(hex: 0x3D4A73), tint: Color(hex: 0xDDE2EE), noteOnTint: Color(hex: 0xBCC5DB)),
      MarkColor(name: "青緑", color: Color(hex: 0x36706C), tint: Color(hex: 0xDCEBEA), noteOnTint: Color(hex: 0xB4D1CF)),
      MarkColor(name: "グレー", color: Color(hex: 0x56636D), tint: Color(hex: 0xE3E7EA), noteOnTint: Color(hex: 0xC3CAD0)),
    ]
  )

  static let sumiDark = ThemeColors(
    backgroundBase: Color(hex: 0x141514),
    backgroundCard: Color(hex: 0x262726),
    backgroundElevated: Color(hex: 0x1F1F1E),
    fillQuaternary: Color(hex: 0x1A1B19),
    fillTertiary: Color(hex: 0x1E1F1E),
    fillSecondary: Color(hex: 0x393A38),
    fillPrimary: Color(hex: 0x404140),
    textPrimary: Color(hex: 0xF2F3F2),
    textSecondary: Color(hex: 0xCCCECC),
    textTertiary: Color(hex: 0xB0B1AF),
    textQuaternary: Color(hex: 0x9A9C99),
    textDisabled: Color(hex: 0x575856),
    borderDefault: Color(hex: 0x363735),
    separator: Color(hex: 0x2B2C2B),
    borderStrong: Color(hex: 0x555755),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xF2F3F2),
    inverseText: Color(hex: 0x141514),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xE4E5E3),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xEFF3EE),
    accentFill: Color(hex: 0xEFF3EE),
    accentOnFill: Color(hex: 0x262725),
    accentFocus: Color(hex: 0x9C9F9B),
    accentBorder: Color(hex: 0x737572),
    accentContainer: Color(hex: 0x2E2F2E),
    accentSwitch: Color(hex: 0xCED2CD),
    calendarOffTint: Color(hex: 0x313230),
    calendarNoteMarker: Color(hex: 0x3E3F3D),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xEFF3EE), tint: Color(hex: 0x313230), noteOnTint: Color(hex: 0x4B4C4A)),
      MarkColor(name: "からし", color: Color(hex: 0xD6BB77), tint: Color(hex: 0x3A3118), noteOnTint: Color(hex: 0x574B2A)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xE6B285), tint: Color(hex: 0x402D1C), noteOnTint: Color(hex: 0x5F462F)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xEFAB95), tint: Color(hex: 0x442A23), noteOnTint: Color(hex: 0x654238)),
      MarkColor(name: "赤", color: Color(hex: 0xFEA194), tint: Color(hex: 0x432A26), noteOnTint: Color(hex: 0x63423C)),
      MarkColor(name: "ローズ", color: Color(hex: 0xEDA8B6), tint: Color(hex: 0x43292E), noteOnTint: Color(hex: 0x634047)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD8ACDD), tint: Color(hex: 0x3B2B3D), noteOnTint: Color(hex: 0x58435B)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC2B4EC), tint: Color(hex: 0x332E44), noteOnTint: Color(hex: 0x4E4764)),
      MarkColor(name: "藍", color: Color(hex: 0xAFBAF1), tint: Color(hex: 0x2C3046), noteOnTint: Color(hex: 0x444A67)),
      MarkColor(name: "紺", color: Color(hex: 0xC0D0FC), tint: Color(hex: 0x2C3142), noteOnTint: Color(hex: 0x444B62)),
      MarkColor(name: "青緑", color: Color(hex: 0x95CAC5), tint: Color(hex: 0x213635), noteOnTint: Color(hex: 0x365250)),
      MarkColor(name: "グレー", color: Color(hex: 0xB3C0CA), tint: Color(hex: 0x2E3237), noteOnTint: Color(hex: 0x474C53)),
    ]
  )

  static let milkteaLight = ThemeColors(
    backgroundBase: Color(hex: 0xFFFCF9),
    backgroundCard: Color(hex: 0xFFFCF9),
    backgroundElevated: Color(hex: 0xFFFCF9),
    fillQuaternary: Color(hex: 0xFAF6F2),
    fillTertiary: Color(hex: 0xF5EFEA),
    fillSecondary: Color(hex: 0xEDE6DE),
    fillPrimary: Color(hex: 0xE0D5CB),
    textPrimary: Color(hex: 0x36312C),
    textSecondary: Color(hex: 0x66584B),
    textTertiary: Color(hex: 0x807468),
    textQuaternary: Color(hex: 0x978C80),
    textDisabled: Color(hex: 0xC5BAAF),
    borderDefault: Color(hex: 0xE8E0D8),
    separator: Color(hex: 0xF2ECE6),
    borderStrong: Color(hex: 0xCDBBA8),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x36312C),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x3F372F),
    scrim: Color(hex: 0x36312C, alpha: 0x35),
    shadowSmall: Color(hex: 0x36312C, alpha: 0x14),
    shadowMedium: Color(hex: 0x36312C, alpha: 0x1F),
    shadowLarge: Color(hex: 0x36312C, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x7C6447),
    accentFill: Color(hex: 0x7C6447),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0x9B856A),
    accentBorder: Color(hex: 0xBBAB98),
    accentContainer: Color(hex: 0xF4F0EC),
    accentSwitch: Color(hex: 0x7C6447),
    calendarOffTint: Color(hex: 0xECE5DC),
    calendarNoteMarker: Color(hex: 0xE2D7C9),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x7C6447), tint: Color(hex: 0xECE5DC), noteOnTint: Color(hex: 0xD4C7B6)),
      MarkColor(name: "からし", color: Color(hex: 0x846F39), tint: Color(hex: 0xF1EAD7), noteOnTint: Color(hex: 0xD9CCA8)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x8C6441), tint: Color(hex: 0xF2E5D7), noteOnTint: Color(hex: 0xDEC6AB)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x895646), tint: Color(hex: 0xEFE0D9), noteOnTint: Color(hex: 0xDBC0B3)),
      MarkColor(name: "赤", color: Color(hex: 0x8E4A41), tint: Color(hex: 0xF0DEDB), noteOnTint: Color(hex: 0xDEBDB7)),
      MarkColor(name: "ローズ", color: Color(hex: 0x83515C), tint: Color(hex: 0xEFE1E4), noteOnTint: Color(hex: 0xDAC0C6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x6F4F73), tint: Color(hex: 0xECE2ED), noteOnTint: Color(hex: 0xD4C1D6)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5E527B), tint: Color(hex: 0xE7E3ED), noteOnTint: Color(hex: 0xCBC4D6)),
      MarkColor(name: "藍", color: Color(hex: 0x4D557C), tint: Color(hex: 0xE4E6EF), noteOnTint: Color(hex: 0xC5C8D9)),
      MarkColor(name: "紺", color: Color(hex: 0x414B6A), tint: Color(hex: 0xDEE2EB), noteOnTint: Color(hex: 0xBDC5D5)),
      MarkColor(name: "青緑", color: Color(hex: 0x456D6A), tint: Color(hex: 0xDFEAE9), noteOnTint: Color(hex: 0xBACFCD)),
      MarkColor(name: "グレー", color: Color(hex: 0x59636A), tint: Color(hex: 0xE4E7E9), noteOnTint: Color(hex: 0xC5CACE)),
    ]
  )

  static let milkteaDark = ThemeColors(
    backgroundBase: Color(hex: 0x161411),
    backgroundCard: Color(hex: 0x2B2620),
    backgroundElevated: Color(hex: 0x231E1A),
    fillQuaternary: Color(hex: 0x1F1913),
    fillTertiary: Color(hex: 0x231E18),
    fillSecondary: Color(hex: 0x3F3831),
    fillPrimary: Color(hex: 0x45403A),
    textPrimary: Color(hex: 0xF7F2ED),
    textSecondary: Color(hex: 0xD4CCC4),
    textTertiary: Color(hex: 0xB8AFA6),
    textQuaternary: Color(hex: 0xA29990),
    textDisabled: Color(hex: 0x5C5751),
    borderDefault: Color(hex: 0x3B362F),
    separator: Color(hex: 0x302B25),
    borderStrong: Color(hex: 0x5D554D),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xF7F2ED),
    inverseText: Color(hex: 0x161411),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xE9E4DE),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xCCB395),
    accentFill: Color(hex: 0xCCB395),
    accentOnFill: Color(hex: 0x2D251C),
    accentFocus: Color(hex: 0xAF9B83),
    accentBorder: Color(hex: 0x807261),
    accentContainer: Color(hex: 0x342E27),
    accentSwitch: Color(hex: 0xCCB395),
    calendarOffTint: Color(hex: 0x393025),
    calendarNoteMarker: Color(hex: 0x463D31),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xCCB395), tint: Color(hex: 0x393025), noteOnTint: Color(hex: 0x564A3B)),
      MarkColor(name: "からし", color: Color(hex: 0xD0BC8B), tint: Color(hex: 0x38311F), noteOnTint: Color(hex: 0x544B33)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xDCB594), tint: Color(hex: 0x3D2E22), noteOnTint: Color(hex: 0x5B4737)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xE4B0A0), tint: Color(hex: 0x402C27), noteOnTint: Color(hex: 0x5F443E)),
      MarkColor(name: "赤", color: Color(hex: 0xEFA99F), tint: Color(hex: 0x3F2C29), noteOnTint: Color(hex: 0x5E4440)),
      MarkColor(name: "ローズ", color: Color(hex: 0xE2AEB8), tint: Color(hex: 0x3F2B2F), noteOnTint: Color(hex: 0x5E4348)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD2B1D5), tint: Color(hex: 0x392D3A), noteOnTint: Color(hex: 0x564657)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC1B7E1), tint: Color(hex: 0x332F40), noteOnTint: Color(hex: 0x4E485F)),
      MarkColor(name: "藍", color: Color(hex: 0xB2BBE4), tint: Color(hex: 0x2D3141), noteOnTint: Color(hex: 0x464B60)),
      MarkColor(name: "紺", color: Color(hex: 0xC4D0F1), tint: Color(hex: 0x2D313E), noteOnTint: Color(hex: 0x464B5C)),
      MarkColor(name: "青緑", color: Color(hex: 0xA0C7C3), tint: Color(hex: 0x263534), noteOnTint: Color(hex: 0x3C504F)),
      MarkColor(name: "グレー", color: Color(hex: 0xB6BFC7), tint: Color(hex: 0x2F3236), noteOnTint: Color(hex: 0x484C52)),
    ]
  )

  static let matchaLight = ThemeColors(
    backgroundBase: Color(hex: 0xFFFFFF),
    backgroundCard: Color(hex: 0xFFFFFF),
    backgroundElevated: Color(hex: 0xFFFFFF),
    fillQuaternary: Color(hex: 0xF7F7F3),
    fillTertiary: Color(hex: 0xF0F1EC),
    fillSecondary: Color(hex: 0xE7E8E0),
    fillPrimary: Color(hex: 0xD7D8CE),
    textPrimary: Color(hex: 0x32322E),
    textSecondary: Color(hex: 0x5C5C4F),
    textTertiary: Color(hex: 0x77786B),
    textQuaternary: Color(hex: 0x8E8F84),
    textDisabled: Color(hex: 0xBCBDB2),
    borderDefault: Color(hex: 0xE2E2DA),
    separator: Color(hex: 0xEDEEE7),
    borderStrong: Color(hex: 0xBFC0AE),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x32322E),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x393931),
    scrim: Color(hex: 0x32322E, alpha: 0x35),
    shadowSmall: Color(hex: 0x32322E, alpha: 0x14),
    shadowMedium: Color(hex: 0x32322E, alpha: 0x1F),
    shadowLarge: Color(hex: 0x32322E, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x616A22),
    accentFill: Color(hex: 0x616A22),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0x808A4C),
    accentBorder: Color(hex: 0xACB389),
    accentContainer: Color(hex: 0xF0F2E8),
    accentSwitch: Color(hex: 0x616A22),
    calendarOffTint: Color(hex: 0xE5E9D6),
    calendarNoteMarker: Color(hex: 0xD7DDBF),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x616A22), tint: Color(hex: 0xE5E9D6), noteOnTint: Color(hex: 0xC7CEAA)),
      MarkColor(name: "からし", color: Color(hex: 0x846F39), tint: Color(hex: 0xF1EAD7), noteOnTint: Color(hex: 0xD9CCA8)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x8C6441), tint: Color(hex: 0xF2E5D7), noteOnTint: Color(hex: 0xDEC6AB)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x895646), tint: Color(hex: 0xEFE0D9), noteOnTint: Color(hex: 0xDBC0B3)),
      MarkColor(name: "赤", color: Color(hex: 0x8E4A41), tint: Color(hex: 0xF0DEDB), noteOnTint: Color(hex: 0xDEBDB7)),
      MarkColor(name: "ローズ", color: Color(hex: 0x83515C), tint: Color(hex: 0xEFE1E4), noteOnTint: Color(hex: 0xDAC0C6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x6F4F73), tint: Color(hex: 0xECE2ED), noteOnTint: Color(hex: 0xD4C1D6)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5E527B), tint: Color(hex: 0xE7E3ED), noteOnTint: Color(hex: 0xCBC4D6)),
      MarkColor(name: "藍", color: Color(hex: 0x4D557C), tint: Color(hex: 0xE4E6EF), noteOnTint: Color(hex: 0xC5C8D9)),
      MarkColor(name: "紺", color: Color(hex: 0x414B6A), tint: Color(hex: 0xDEE2EB), noteOnTint: Color(hex: 0xBDC5D5)),
      MarkColor(name: "青緑", color: Color(hex: 0x456D6A), tint: Color(hex: 0xDFEAE9), noteOnTint: Color(hex: 0xBACFCD)),
      MarkColor(name: "グレー", color: Color(hex: 0x59636A), tint: Color(hex: 0xE4E7E9), noteOnTint: Color(hex: 0xC5CACE)),
    ]
  )

  static let matchaDark = ThemeColors(
    backgroundBase: Color(hex: 0x141512),
    backgroundCard: Color(hex: 0x272722),
    backgroundElevated: Color(hex: 0x1F201B),
    fillQuaternary: Color(hex: 0x1B1B15),
    fillTertiary: Color(hex: 0x1F1F1A),
    fillSecondary: Color(hex: 0x3A3A33),
    fillPrimary: Color(hex: 0x41413C),
    textPrimary: Color(hex: 0xF3F3EF),
    textSecondary: Color(hex: 0xCDCEC6),
    textTertiary: Color(hex: 0xB1B2A8),
    textQuaternary: Color(hex: 0x9B9C93),
    textDisabled: Color(hex: 0x585852),
    borderDefault: Color(hex: 0x373731),
    separator: Color(hex: 0x2C2C27),
    borderStrong: Color(hex: 0x56574F),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xF3F3EF),
    inverseText: Color(hex: 0x141512),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xE5E5DF),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xB4BF7B),
    accentFill: Color(hex: 0xB4BF7B),
    accentOnFill: Color(hex: 0x252913),
    accentFocus: Color(hex: 0x9CA56E),
    accentBorder: Color(hex: 0x727952),
    accentContainer: Color(hex: 0x2E3122),
    accentSwitch: Color(hex: 0xB4BF7B),
    calendarOffTint: Color(hex: 0x30341B),
    calendarNoteMarker: Color(hex: 0x3D4128),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xB4BF7B), tint: Color(hex: 0x30341B), noteOnTint: Color(hex: 0x4A4F2E)),
      MarkColor(name: "からし", color: Color(hex: 0xD0BC8B), tint: Color(hex: 0x38311F), noteOnTint: Color(hex: 0x544B33)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xDCB594), tint: Color(hex: 0x3D2E22), noteOnTint: Color(hex: 0x5B4737)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xE4B0A0), tint: Color(hex: 0x402C27), noteOnTint: Color(hex: 0x5F443E)),
      MarkColor(name: "赤", color: Color(hex: 0xEFA99F), tint: Color(hex: 0x3F2C29), noteOnTint: Color(hex: 0x5E4440)),
      MarkColor(name: "ローズ", color: Color(hex: 0xE2AEB8), tint: Color(hex: 0x3F2B2F), noteOnTint: Color(hex: 0x5E4348)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD2B1D5), tint: Color(hex: 0x392D3A), noteOnTint: Color(hex: 0x564657)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC1B7E1), tint: Color(hex: 0x332F40), noteOnTint: Color(hex: 0x4E485F)),
      MarkColor(name: "藍", color: Color(hex: 0xB2BBE4), tint: Color(hex: 0x2D3141), noteOnTint: Color(hex: 0x464B60)),
      MarkColor(name: "紺", color: Color(hex: 0xC4D0F1), tint: Color(hex: 0x2D313E), noteOnTint: Color(hex: 0x464B5C)),
      MarkColor(name: "青緑", color: Color(hex: 0xA0C7C3), tint: Color(hex: 0x263534), noteOnTint: Color(hex: 0x3C504F)),
      MarkColor(name: "グレー", color: Color(hex: 0xB6BFC7), tint: Color(hex: 0x2F3236), noteOnTint: Color(hex: 0x484C52)),
    ]
  )

  static let cocoaLight = ThemeColors(
    backgroundBase: Color(hex: 0xFFFFFF),
    backgroundCard: Color(hex: 0xFFFFFF),
    backgroundElevated: Color(hex: 0xFFFFFF),
    fillQuaternary: Color(hex: 0xFAF5F4),
    fillTertiary: Color(hex: 0xF5EFED),
    fillSecondary: Color(hex: 0xEDE5E2),
    fillPrimary: Color(hex: 0xE0D5D0),
    textPrimary: Color(hex: 0x36312F),
    textSecondary: Color(hex: 0x665851),
    textTertiary: Color(hex: 0x80736E),
    textQuaternary: Color(hex: 0x978B86),
    textDisabled: Color(hex: 0xC5B9B4),
    borderDefault: Color(hex: 0xE9E0DC),
    separator: Color(hex: 0xF2EBE9),
    borderStrong: Color(hex: 0xCDBAB1),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x36312F),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x3F3633),
    scrim: Color(hex: 0x36312F, alpha: 0x35),
    shadowSmall: Color(hex: 0x36312F, alpha: 0x14),
    shadowMedium: Color(hex: 0x36312F, alpha: 0x1F),
    shadowLarge: Color(hex: 0x36312F, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x573A30),
    accentFill: Color(hex: 0x573A30),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0x75594F),
    accentBorder: Color(hex: 0xBEA8A1),
    accentContainer: Color(hex: 0xF5F0EE),
    accentSwitch: Color(hex: 0x573A30),
    calendarOffTint: Color(hex: 0xEEE4E0),
    calendarNoteMarker: Color(hex: 0xE5D5CF),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x573A30), tint: Color(hex: 0xEEE4E0), noteOnTint: Color(hex: 0xD7C5BD)),
      MarkColor(name: "からし", color: Color(hex: 0x846F39), tint: Color(hex: 0xF1EAD7), noteOnTint: Color(hex: 0xD9CCA8)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x8C6441), tint: Color(hex: 0xF2E5D7), noteOnTint: Color(hex: 0xDEC6AB)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x895646), tint: Color(hex: 0xEFE0D9), noteOnTint: Color(hex: 0xDBC0B3)),
      MarkColor(name: "赤", color: Color(hex: 0x8E4A41), tint: Color(hex: 0xF0DEDB), noteOnTint: Color(hex: 0xDEBDB7)),
      MarkColor(name: "ローズ", color: Color(hex: 0x83515C), tint: Color(hex: 0xEFE1E4), noteOnTint: Color(hex: 0xDAC0C6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x6F4F73), tint: Color(hex: 0xECE2ED), noteOnTint: Color(hex: 0xD4C1D6)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5E527B), tint: Color(hex: 0xE7E3ED), noteOnTint: Color(hex: 0xCBC4D6)),
      MarkColor(name: "藍", color: Color(hex: 0x4D557C), tint: Color(hex: 0xE4E6EF), noteOnTint: Color(hex: 0xC5C8D9)),
      MarkColor(name: "紺", color: Color(hex: 0x414B6A), tint: Color(hex: 0xDEE2EB), noteOnTint: Color(hex: 0xBDC5D5)),
      MarkColor(name: "青緑", color: Color(hex: 0x456D6A), tint: Color(hex: 0xDFEAE9), noteOnTint: Color(hex: 0xBACFCD)),
      MarkColor(name: "グレー", color: Color(hex: 0x59636A), tint: Color(hex: 0xE4E7E9), noteOnTint: Color(hex: 0xC5CACE)),
    ]
  )

  static let cocoaDark = ThemeColors(
    backgroundBase: Color(hex: 0x161413),
    backgroundCard: Color(hex: 0x2B2523),
    backgroundElevated: Color(hex: 0x231E1C),
    fillQuaternary: Color(hex: 0x1F1916),
    fillTertiary: Color(hex: 0x231D1B),
    fillSecondary: Color(hex: 0x3F3835),
    fillPrimary: Color(hex: 0x453F3D),
    textPrimary: Color(hex: 0xF7F2F0),
    textSecondary: Color(hex: 0xD4CBC7),
    textTertiary: Color(hex: 0xB9AFAA),
    textQuaternary: Color(hex: 0xA29995),
    textDisabled: Color(hex: 0x5C5653),
    borderDefault: Color(hex: 0x3B3532),
    separator: Color(hex: 0x302A28),
    borderStrong: Color(hex: 0x5D5450),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xF7F2F0),
    inverseText: Color(hex: 0x161413),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xEAE3E0),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xD1AFA3),
    accentFill: Color(hex: 0xD1AFA3),
    accentOnFill: Color(hex: 0x2E2420),
    accentFocus: Color(hex: 0xB3978E),
    accentBorder: Color(hex: 0x836F69),
    accentContainer: Color(hex: 0x352D2A),
    accentSwitch: Color(hex: 0xD1AFA3),
    calendarOffTint: Color(hex: 0x3B2E2A),
    calendarNoteMarker: Color(hex: 0x483B37),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xD1AFA3), tint: Color(hex: 0x3B2E2A), noteOnTint: Color(hex: 0x584742)),
      MarkColor(name: "からし", color: Color(hex: 0xD0BC8B), tint: Color(hex: 0x38311F), noteOnTint: Color(hex: 0x544B33)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xDCB594), tint: Color(hex: 0x3D2E22), noteOnTint: Color(hex: 0x5B4737)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xE4B0A0), tint: Color(hex: 0x402C27), noteOnTint: Color(hex: 0x5F443E)),
      MarkColor(name: "赤", color: Color(hex: 0xEFA99F), tint: Color(hex: 0x3F2C29), noteOnTint: Color(hex: 0x5E4440)),
      MarkColor(name: "ローズ", color: Color(hex: 0xE2AEB8), tint: Color(hex: 0x3F2B2F), noteOnTint: Color(hex: 0x5E4348)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD2B1D5), tint: Color(hex: 0x392D3A), noteOnTint: Color(hex: 0x564657)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC1B7E1), tint: Color(hex: 0x332F40), noteOnTint: Color(hex: 0x4E485F)),
      MarkColor(name: "藍", color: Color(hex: 0xB2BBE4), tint: Color(hex: 0x2D3141), noteOnTint: Color(hex: 0x464B60)),
      MarkColor(name: "紺", color: Color(hex: 0xC4D0F1), tint: Color(hex: 0x2D313E), noteOnTint: Color(hex: 0x464B5C)),
      MarkColor(name: "青緑", color: Color(hex: 0xA0C7C3), tint: Color(hex: 0x263534), noteOnTint: Color(hex: 0x3C504F)),
      MarkColor(name: "グレー", color: Color(hex: 0xB6BFC7), tint: Color(hex: 0x2F3236), noteOnTint: Color(hex: 0x484C52)),
    ]
  )

  static let sodaLight = ThemeColors(
    backgroundBase: Color(hex: 0xFFFFFF),
    backgroundCard: Color(hex: 0xFFFFFF),
    backgroundElevated: Color(hex: 0xFFFFFF),
    fillQuaternary: Color(hex: 0xF3F7F8),
    fillTertiary: Color(hex: 0xEDF1F2),
    fillSecondary: Color(hex: 0xE1E9E9),
    fillPrimary: Color(hex: 0xCFDADB),
    textPrimary: Color(hex: 0x2E3334),
    textSecondary: Color(hex: 0x505E60),
    textTertiary: Color(hex: 0x6D797B),
    textQuaternary: Color(hex: 0x859091),
    textDisabled: Color(hex: 0xB4BEC0),
    borderDefault: Color(hex: 0xDBE3E4),
    separator: Color(hex: 0xE8EEEF),
    borderStrong: Color(hex: 0xB0C3C5),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x2E3334),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x323A3B),
    scrim: Color(hex: 0x2E3334, alpha: 0x35),
    shadowSmall: Color(hex: 0x2E3334, alpha: 0x14),
    shadowMedium: Color(hex: 0x2E3334, alpha: 0x1F),
    shadowLarge: Color(hex: 0x2E3334, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x1D6971),
    accentFill: Color(hex: 0x1D6971),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0x4B8990),
    accentBorder: Color(hex: 0x8DB7BB),
    accentContainer: Color(hex: 0xEAF3F4),
    accentSwitch: Color(hex: 0x1D6971),
    calendarOffTint: Color(hex: 0xD8EAEC),
    calendarNoteMarker: Color(hex: 0xC3DFE3),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x1D6971), tint: Color(hex: 0xD8EAEC), noteOnTint: Color(hex: 0xAED0D4)),
      MarkColor(name: "からし", color: Color(hex: 0x8A6D1A), tint: Color(hex: 0xF3EAD0), noteOnTint: Color(hex: 0xDDCC9B)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x95602E), tint: Color(hex: 0xF5E4D2), noteOnTint: Color(hex: 0xE3C4A2)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x93503A), tint: Color(hex: 0xF3DFD6), noteOnTint: Color(hex: 0xE2BEAD)),
      MarkColor(name: "赤", color: Color(hex: 0x9B3F35), tint: Color(hex: 0xF4DCD8), noteOnTint: Color(hex: 0xE5B9B2)),
      MarkColor(name: "ローズ", color: Color(hex: 0x8D4A5A), tint: Color(hex: 0xF2E0E4), noteOnTint: Color(hex: 0xDFBEC6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x75497A), tint: Color(hex: 0xEEE1EF), noteOnTint: Color(hex: 0xD7BFD9)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5F4F86), tint: Color(hex: 0xE8E2F0), noteOnTint: Color(hex: 0xCDC2DC)),
      MarkColor(name: "藍", color: Color(hex: 0x4A5388), tint: Color(hex: 0xE3E6F2), noteOnTint: Color(hex: 0xC3C8DE)),
      MarkColor(name: "紺", color: Color(hex: 0x3D4A73), tint: Color(hex: 0xDDE2EE), noteOnTint: Color(hex: 0xBCC5DB)),
      MarkColor(name: "青緑", color: Color(hex: 0x36706C), tint: Color(hex: 0xDCEBEA), noteOnTint: Color(hex: 0xB4D1CF)),
      MarkColor(name: "グレー", color: Color(hex: 0x56636D), tint: Color(hex: 0xE3E7EA), noteOnTint: Color(hex: 0xC3CAD0)),
    ]
  )

  static let sodaDark = ThemeColors(
    backgroundBase: Color(hex: 0x121515),
    backgroundCard: Color(hex: 0x232829),
    backgroundElevated: Color(hex: 0x1C2021),
    fillQuaternary: Color(hex: 0x161C1D),
    fillTertiary: Color(hex: 0x1B2021),
    fillSecondary: Color(hex: 0x343B3C),
    fillPrimary: Color(hex: 0x3D4243),
    textPrimary: Color(hex: 0xEFF4F4),
    textSecondary: Color(hex: 0xC7CFD0),
    textTertiary: Color(hex: 0xAAB3B4),
    textQuaternary: Color(hex: 0x949D9E),
    textDisabled: Color(hex: 0x53595A),
    borderDefault: Color(hex: 0x323839),
    separator: Color(hex: 0x282D2E),
    borderStrong: Color(hex: 0x505859),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xEFF4F4),
    inverseText: Color(hex: 0x121515),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xE0E6E7),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x82C5CC),
    accentFill: Color(hex: 0x82C5CC),
    accentOnFill: Color(hex: 0x152A2D),
    accentFocus: Color(hex: 0x73A9AF),
    accentBorder: Color(hex: 0x567C81),
    accentContainer: Color(hex: 0x243234),
    accentSwitch: Color(hex: 0x82C5CC),
    calendarOffTint: Color(hex: 0x1D3639),
    calendarNoteMarker: Color(hex: 0x2A4346),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x82C5CC), tint: Color(hex: 0x1D3639), noteOnTint: Color(hex: 0x315256)),
      MarkColor(name: "からし", color: Color(hex: 0xD6BB77), tint: Color(hex: 0x3A3118), noteOnTint: Color(hex: 0x574B2A)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xE6B285), tint: Color(hex: 0x402D1C), noteOnTint: Color(hex: 0x5F462F)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xEFAB95), tint: Color(hex: 0x442A23), noteOnTint: Color(hex: 0x654238)),
      MarkColor(name: "赤", color: Color(hex: 0xFEA194), tint: Color(hex: 0x432A26), noteOnTint: Color(hex: 0x63423C)),
      MarkColor(name: "ローズ", color: Color(hex: 0xEDA8B6), tint: Color(hex: 0x43292E), noteOnTint: Color(hex: 0x634047)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD8ACDD), tint: Color(hex: 0x3B2B3D), noteOnTint: Color(hex: 0x58435B)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC2B4EC), tint: Color(hex: 0x332E44), noteOnTint: Color(hex: 0x4E4764)),
      MarkColor(name: "藍", color: Color(hex: 0xAFBAF1), tint: Color(hex: 0x2C3046), noteOnTint: Color(hex: 0x444A67)),
      MarkColor(name: "紺", color: Color(hex: 0xC0D0FC), tint: Color(hex: 0x2C3142), noteOnTint: Color(hex: 0x444B62)),
      MarkColor(name: "青緑", color: Color(hex: 0x95CAC5), tint: Color(hex: 0x213635), noteOnTint: Color(hex: 0x365250)),
      MarkColor(name: "グレー", color: Color(hex: 0xB3C0CA), tint: Color(hex: 0x2E3237), noteOnTint: Color(hex: 0x474C53)),
    ]
  )

  static let sakuraLight = ThemeColors(
    backgroundBase: Color(hex: 0xFFFFFF),
    backgroundCard: Color(hex: 0xFFFFFF),
    backgroundElevated: Color(hex: 0xFFFFFF),
    fillQuaternary: Color(hex: 0xFAF5F6),
    fillTertiary: Color(hex: 0xF4EFEF),
    fillSecondary: Color(hex: 0xEDE5E6),
    fillPrimary: Color(hex: 0xDFD4D5),
    textPrimary: Color(hex: 0x363031),
    textSecondary: Color(hex: 0x655759),
    textTertiary: Color(hex: 0x807374),
    textQuaternary: Color(hex: 0x968A8C),
    textDisabled: Color(hex: 0xC4B9BA),
    borderDefault: Color(hex: 0xE8DFE0),
    separator: Color(hex: 0xF2EBEC),
    borderStrong: Color(hex: 0xCDB9BB),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x363031),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x3E3637),
    scrim: Color(hex: 0x363031, alpha: 0x35),
    shadowSmall: Color(hex: 0x363031, alpha: 0x14),
    shadowMedium: Color(hex: 0x363031, alpha: 0x1F),
    shadowLarge: Color(hex: 0x363031, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x88515D),
    accentFill: Color(hex: 0x88515D),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0xA7727D),
    accentBorder: Color(hex: 0xC9A2A9),
    accentContainer: Color(hex: 0xF8EEF0),
    accentSwitch: Color(hex: 0x88515D),
    calendarOffTint: Color(hex: 0xF3E1E4),
    calendarNoteMarker: Color(hex: 0xEDD1D6),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x88515D), tint: Color(hex: 0xF3E1E4), noteOnTint: Color(hex: 0xE0BFC5)),
      MarkColor(name: "からし", color: Color(hex: 0x846F39), tint: Color(hex: 0xF1EAD7), noteOnTint: Color(hex: 0xD9CCA8)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x8C6441), tint: Color(hex: 0xF2E5D7), noteOnTint: Color(hex: 0xDEC6AB)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x895646), tint: Color(hex: 0xEFE0D9), noteOnTint: Color(hex: 0xDBC0B3)),
      MarkColor(name: "赤", color: Color(hex: 0x8E4A41), tint: Color(hex: 0xF0DEDB), noteOnTint: Color(hex: 0xDEBDB7)),
      MarkColor(name: "ローズ", color: Color(hex: 0x83515C), tint: Color(hex: 0xEFE1E4), noteOnTint: Color(hex: 0xDAC0C6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x6F4F73), tint: Color(hex: 0xECE2ED), noteOnTint: Color(hex: 0xD4C1D6)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5E527B), tint: Color(hex: 0xE7E3ED), noteOnTint: Color(hex: 0xCBC4D6)),
      MarkColor(name: "藍", color: Color(hex: 0x4D557C), tint: Color(hex: 0xE4E6EF), noteOnTint: Color(hex: 0xC5C8D9)),
      MarkColor(name: "紺", color: Color(hex: 0x414B6A), tint: Color(hex: 0xDEE2EB), noteOnTint: Color(hex: 0xBDC5D5)),
      MarkColor(name: "青緑", color: Color(hex: 0x456D6A), tint: Color(hex: 0xDFEAE9), noteOnTint: Color(hex: 0xBACFCD)),
      MarkColor(name: "グレー", color: Color(hex: 0x59636A), tint: Color(hex: 0xE4E7E9), noteOnTint: Color(hex: 0xC5CACE)),
    ]
  )

  static let sakuraDark = ThemeColors(
    backgroundBase: Color(hex: 0x161414),
    backgroundCard: Color(hex: 0x2B2526),
    backgroundElevated: Color(hex: 0x221E1E),
    fillQuaternary: Color(hex: 0x1F191A),
    fillTertiary: Color(hex: 0x231D1E),
    fillSecondary: Color(hex: 0x3F3738),
    fillPrimary: Color(hex: 0x453F40),
    textPrimary: Color(hex: 0xF7F2F2),
    textSecondary: Color(hex: 0xD4CBCC),
    textTertiary: Color(hex: 0xB8AEAF),
    textQuaternary: Color(hex: 0xA29899),
    textDisabled: Color(hex: 0x5C5656),
    borderDefault: Color(hex: 0x3B3535),
    separator: Color(hex: 0x302A2B),
    borderStrong: Color(hex: 0x5C5455),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xF7F2F2),
    inverseText: Color(hex: 0x161414),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xE9E3E3),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xE0A5B0),
    accentFill: Color(hex: 0xE0A5B0),
    accentOnFill: Color(hex: 0x332124),
    accentFocus: Color(hex: 0xC08F99),
    accentBorder: Color(hex: 0x8C6A70),
    accentContainer: Color(hex: 0x382B2D),
    accentSwitch: Color(hex: 0xE0A5B0),
    calendarOffTint: Color(hex: 0x402B2F),
    calendarNoteMarker: Color(hex: 0x4D383C),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xE0A5B0), tint: Color(hex: 0x402B2F), noteOnTint: Color(hex: 0x5F4348)),
      MarkColor(name: "からし", color: Color(hex: 0xD0BC8B), tint: Color(hex: 0x38311F), noteOnTint: Color(hex: 0x544B33)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xDCB594), tint: Color(hex: 0x3D2E22), noteOnTint: Color(hex: 0x5B4737)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xE4B0A0), tint: Color(hex: 0x402C27), noteOnTint: Color(hex: 0x5F443E)),
      MarkColor(name: "赤", color: Color(hex: 0xEFA99F), tint: Color(hex: 0x3F2C29), noteOnTint: Color(hex: 0x5E4440)),
      MarkColor(name: "ローズ", color: Color(hex: 0xE2AEB8), tint: Color(hex: 0x3F2B2F), noteOnTint: Color(hex: 0x5E4348)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD2B1D5), tint: Color(hex: 0x392D3A), noteOnTint: Color(hex: 0x564657)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC1B7E1), tint: Color(hex: 0x332F40), noteOnTint: Color(hex: 0x4E485F)),
      MarkColor(name: "藍", color: Color(hex: 0xB2BBE4), tint: Color(hex: 0x2D3141), noteOnTint: Color(hex: 0x464B60)),
      MarkColor(name: "紺", color: Color(hex: 0xC4D0F1), tint: Color(hex: 0x2D313E), noteOnTint: Color(hex: 0x464B5C)),
      MarkColor(name: "青緑", color: Color(hex: 0xA0C7C3), tint: Color(hex: 0x263534), noteOnTint: Color(hex: 0x3C504F)),
      MarkColor(name: "グレー", color: Color(hex: 0xB6BFC7), tint: Color(hex: 0x2F3236), noteOnTint: Color(hex: 0x484C52)),
    ]
  )

  static let sumireLight = ThemeColors(
    backgroundBase: Color(hex: 0xFFFFFF),
    backgroundCard: Color(hex: 0xFFFFFF),
    backgroundElevated: Color(hex: 0xFFFFFF),
    fillQuaternary: Color(hex: 0xF6F6F9),
    fillTertiary: Color(hex: 0xF0F0F4),
    fillSecondary: Color(hex: 0xE7E6EC),
    fillPrimary: Color(hex: 0xD7D6DE),
    textPrimary: Color(hex: 0x323135),
    textSecondary: Color(hex: 0x5B5964),
    textTertiary: Color(hex: 0x77757F),
    textQuaternary: Color(hex: 0x8E8C95),
    textDisabled: Color(hex: 0xBCBBC3),
    borderDefault: Color(hex: 0xE2E1E7),
    separator: Color(hex: 0xEDECF1),
    borderStrong: Color(hex: 0xBFBCCB),
    calendarHoliday: Color(hex: 0xA96561),
    calendarSaturday: Color(hex: 0x6682A0),
    dangerDefault: Color(hex: 0xB0564F),
    dangerFill: Color(hex: 0xB0564F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0x323135),
    inverseText: Color(hex: 0xFFFFFF),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0x39383E),
    scrim: Color(hex: 0x323135, alpha: 0x35),
    shadowSmall: Color(hex: 0x323135, alpha: 0x14),
    shadowMedium: Color(hex: 0x323135, alpha: 0x1F),
    shadowLarge: Color(hex: 0x323135, alpha: 0x2E),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0x5F5286),
    accentFill: Color(hex: 0x5F5286),
    accentOnFill: Color(hex: 0xFFFFFF),
    accentFocus: Color(hex: 0x7E73A4),
    accentBorder: Color(hex: 0xAFA8CC),
    accentContainer: Color(hex: 0xF1F0F8),
    accentSwitch: Color(hex: 0x5F5286),
    calendarOffTint: Color(hex: 0xE7E4F4),
    calendarNoteMarker: Color(hex: 0xDAD5EE),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0x5F5286), tint: Color(hex: 0xE7E4F4), noteOnTint: Color(hex: 0xCAC5E2)),
      MarkColor(name: "からし", color: Color(hex: 0x8A6D1A), tint: Color(hex: 0xF3EAD0), noteOnTint: Color(hex: 0xDDCC9B)),
      MarkColor(name: "オレンジ", color: Color(hex: 0x95602E), tint: Color(hex: 0xF5E4D2), noteOnTint: Color(hex: 0xE3C4A2)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0x93503A), tint: Color(hex: 0xF3DFD6), noteOnTint: Color(hex: 0xE2BEAD)),
      MarkColor(name: "赤", color: Color(hex: 0x9B3F35), tint: Color(hex: 0xF4DCD8), noteOnTint: Color(hex: 0xE5B9B2)),
      MarkColor(name: "ローズ", color: Color(hex: 0x8D4A5A), tint: Color(hex: 0xF2E0E4), noteOnTint: Color(hex: 0xDFBEC6)),
      MarkColor(name: "すみれ", color: Color(hex: 0x75497A), tint: Color(hex: 0xEEE1EF), noteOnTint: Color(hex: 0xD7BFD9)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0x5F4F86), tint: Color(hex: 0xE8E2F0), noteOnTint: Color(hex: 0xCDC2DC)),
      MarkColor(name: "藍", color: Color(hex: 0x4A5388), tint: Color(hex: 0xE3E6F2), noteOnTint: Color(hex: 0xC3C8DE)),
      MarkColor(name: "紺", color: Color(hex: 0x3D4A73), tint: Color(hex: 0xDDE2EE), noteOnTint: Color(hex: 0xBCC5DB)),
      MarkColor(name: "青緑", color: Color(hex: 0x36706C), tint: Color(hex: 0xDCEBEA), noteOnTint: Color(hex: 0xB4D1CF)),
      MarkColor(name: "グレー", color: Color(hex: 0x56636D), tint: Color(hex: 0xE3E7EA), noteOnTint: Color(hex: 0xC3CAD0)),
    ]
  )

  static let sumireDark = ThemeColors(
    backgroundBase: Color(hex: 0x141416),
    backgroundCard: Color(hex: 0x27262B),
    backgroundElevated: Color(hex: 0x1F1F22),
    fillQuaternary: Color(hex: 0x1B1A1F),
    fillTertiary: Color(hex: 0x1F1E23),
    fillSecondary: Color(hex: 0x3A393E),
    fillPrimary: Color(hex: 0x414045),
    textPrimary: Color(hex: 0xF3F2F6),
    textSecondary: Color(hex: 0xCDCCD3),
    textTertiary: Color(hex: 0xB1B0B7),
    textQuaternary: Color(hex: 0x9B9AA1),
    textDisabled: Color(hex: 0x58575C),
    borderDefault: Color(hex: 0x37363B),
    separator: Color(hex: 0x2C2B30),
    borderStrong: Color(hex: 0x56555C),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xF3F2F6),
    inverseText: Color(hex: 0x141416),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xE5E4E9),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xBAAEE6),
    accentFill: Color(hex: 0xBAAEE6),
    accentOnFill: Color(hex: 0x272335),
    accentFocus: Color(hex: 0xA097C4),
    accentBorder: Color(hex: 0x766F8F),
    accentContainer: Color(hex: 0x2F2D39),
    accentSwitch: Color(hex: 0xBAAEE6),
    calendarOffTint: Color(hex: 0x322E43),
    calendarNoteMarker: Color(hex: 0x3F3B51),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xBAAEE6), tint: Color(hex: 0x322E43), noteOnTint: Color(hex: 0x4C4763)),
      MarkColor(name: "からし", color: Color(hex: 0xD6BB77), tint: Color(hex: 0x3A3118), noteOnTint: Color(hex: 0x574B2A)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xE6B285), tint: Color(hex: 0x402D1C), noteOnTint: Color(hex: 0x5F462F)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xEFAB95), tint: Color(hex: 0x442A23), noteOnTint: Color(hex: 0x654238)),
      MarkColor(name: "赤", color: Color(hex: 0xFEA194), tint: Color(hex: 0x432A26), noteOnTint: Color(hex: 0x63423C)),
      MarkColor(name: "ローズ", color: Color(hex: 0xEDA8B6), tint: Color(hex: 0x43292E), noteOnTint: Color(hex: 0x634047)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD8ACDD), tint: Color(hex: 0x3B2B3D), noteOnTint: Color(hex: 0x58435B)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC2B4EC), tint: Color(hex: 0x332E44), noteOnTint: Color(hex: 0x4E4764)),
      MarkColor(name: "藍", color: Color(hex: 0xAFBAF1), tint: Color(hex: 0x2C3046), noteOnTint: Color(hex: 0x444A67)),
      MarkColor(name: "紺", color: Color(hex: 0xC0D0FC), tint: Color(hex: 0x2C3142), noteOnTint: Color(hex: 0x444B62)),
      MarkColor(name: "青緑", color: Color(hex: 0x95CAC5), tint: Color(hex: 0x213635), noteOnTint: Color(hex: 0x365250)),
      MarkColor(name: "グレー", color: Color(hex: 0xB3C0CA), tint: Color(hex: 0x2E3237), noteOnTint: Color(hex: 0x474C53)),
    ]
  )

  static let kissaDark = ThemeColors(
    backgroundBase: Color(hex: 0x171410),
    backgroundCard: Color(hex: 0x2D251E),
    backgroundElevated: Color(hex: 0x241E18),
    fillQuaternary: Color(hex: 0x211911),
    fillTertiary: Color(hex: 0x251D16),
    fillSecondary: Color(hex: 0x41382E),
    fillPrimary: Color(hex: 0x473F38),
    textPrimary: Color(hex: 0xFEF0E8),
    textSecondary: Color(hex: 0xD8CAC3),
    textTertiary: Color(hex: 0xB9AEA9),
    textQuaternary: Color(hex: 0xA29994),
    textDisabled: Color(hex: 0x5C5653),
    borderDefault: Color(hex: 0x3E352D),
    separator: Color(hex: 0x322A23),
    borderStrong: Color(hex: 0x605449),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xFEF0E8),
    inverseText: Color(hex: 0x171410),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xF1E1D9),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xEFAF69),
    accentFill: Color(hex: 0xEFAF69),
    accentOnFill: Color(hex: 0x35220B),
    accentFocus: Color(hex: 0xC4945E),
    accentBorder: Color(hex: 0x906D47),
    accentContainer: Color(hex: 0x382C24),
    accentSwitch: Color(hex: 0xEFAF69),
    calendarOffTint: Color(hex: 0x412D1F),
    calendarNoteMarker: Color(hex: 0x4E392B),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xEFAF69), tint: Color(hex: 0x412D1F), noteOnTint: Color(hex: 0x604633)),
      MarkColor(name: "からし", color: Color(hex: 0xD0BC8B), tint: Color(hex: 0x38311F), noteOnTint: Color(hex: 0x544B33)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xDCB594), tint: Color(hex: 0x3D2E22), noteOnTint: Color(hex: 0x5B4737)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xE4B0A0), tint: Color(hex: 0x402C27), noteOnTint: Color(hex: 0x5F443E)),
      MarkColor(name: "赤", color: Color(hex: 0xEFA99F), tint: Color(hex: 0x3F2C29), noteOnTint: Color(hex: 0x5E4440)),
      MarkColor(name: "ローズ", color: Color(hex: 0xE2AEB8), tint: Color(hex: 0x3F2B2F), noteOnTint: Color(hex: 0x5E4348)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD2B1D5), tint: Color(hex: 0x392D3A), noteOnTint: Color(hex: 0x564657)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC1B7E1), tint: Color(hex: 0x332F40), noteOnTint: Color(hex: 0x4E485F)),
      MarkColor(name: "藍", color: Color(hex: 0xB2BBE4), tint: Color(hex: 0x2D3141), noteOnTint: Color(hex: 0x464B60)),
      MarkColor(name: "紺", color: Color(hex: 0xC4D0F1), tint: Color(hex: 0x2D313E), noteOnTint: Color(hex: 0x464B5C)),
      MarkColor(name: "青緑", color: Color(hex: 0xA0C7C3), tint: Color(hex: 0x263534), noteOnTint: Color(hex: 0x3C504F)),
      MarkColor(name: "グレー", color: Color(hex: 0xB6BFC7), tint: Color(hex: 0x2F3236), noteOnTint: Color(hex: 0x484C52)),
    ]
  )

  static let tsukiyoDark = ThemeColors(
    backgroundBase: Color(hex: 0x0F1526),
    backgroundCard: Color(hex: 0x222938),
    backgroundElevated: Color(hex: 0x1C212D),
    fillQuaternary: Color(hex: 0x151C2D),
    fillTertiary: Color(hex: 0x1A2130),
    fillSecondary: Color(hex: 0x333B4E),
    fillPrimary: Color(hex: 0x3C4352),
    textPrimary: Color(hex: 0xEEF3FF),
    textSecondary: Color(hex: 0xC3CEE4),
    textTertiary: Color(hex: 0xA5B1CB),
    textQuaternary: Color(hex: 0x909BB4),
    textDisabled: Color(hex: 0x505868),
    borderDefault: Color(hex: 0x313949),
    separator: Color(hex: 0x272E3D),
    borderStrong: Color(hex: 0x4E586E),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xEEF3FF),
    inverseText: Color(hex: 0x11141B),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xDDE5F5),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xEBD47D),
    accentFill: Color(hex: 0xEBD47D),
    accentOnFill: Color(hex: 0x2D260A),
    accentFocus: Color(hex: 0xAF9E5D),
    accentBorder: Color(hex: 0x807446),
    accentContainer: Color(hex: 0x342F1E),
    accentSwitch: Color(hex: 0xE8D17A),
    calendarOffTint: Color(hex: 0x393112),
    calendarNoteMarker: Color(hex: 0x463E1F),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xEBD47D), tint: Color(hex: 0x393112), noteOnTint: Color(hex: 0x564B22)),
      MarkColor(name: "からし", color: Color(hex: 0xD2BC83), tint: Color(hex: 0x39311D), noteOnTint: Color(hex: 0x564B30)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xE0B48E), tint: Color(hex: 0x3E2E20), noteOnTint: Color(hex: 0x5C4734)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xE8AE9B), tint: Color(hex: 0x412B25), noteOnTint: Color(hex: 0x61433B)),
      MarkColor(name: "赤", color: Color(hex: 0xF5A69A), tint: Color(hex: 0x412B28), noteOnTint: Color(hex: 0x61433F)),
      MarkColor(name: "ローズ", color: Color(hex: 0xE7ACB7), tint: Color(hex: 0x412A2F), noteOnTint: Color(hex: 0x614248)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD4AFD8), tint: Color(hex: 0x3A2C3B), noteOnTint: Color(hex: 0x574458)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC1B6E5), tint: Color(hex: 0x332F41), noteOnTint: Color(hex: 0x4D4860)),
      MarkColor(name: "藍", color: Color(hex: 0xB1BBE9), tint: Color(hex: 0x2D3043), noteOnTint: Color(hex: 0x464A63)),
      MarkColor(name: "紺", color: Color(hex: 0xC3D0F6), tint: Color(hex: 0x2D3140), noteOnTint: Color(hex: 0x464B5F)),
      MarkColor(name: "青緑", color: Color(hex: 0x9CC8C4), tint: Color(hex: 0x243534), noteOnTint: Color(hex: 0x3A504F)),
      MarkColor(name: "グレー", color: Color(hex: 0xB5C0C8), tint: Color(hex: 0x2F3236), noteOnTint: Color(hex: 0x484C52)),
    ]
  )

  static let kokubanDark = ThemeColors(
    backgroundBase: Color(hex: 0x0C2019),
    backgroundCard: Color(hex: 0x20342B),
    backgroundElevated: Color(hex: 0x1C2B24),
    fillQuaternary: Color(hex: 0x11281E),
    fillTertiary: Color(hex: 0x182C23),
    fillSecondary: Color(hex: 0x30483D),
    fillPrimary: Color(hex: 0x3B4F46),
    textPrimary: Color(hex: 0xE8F7F0),
    textSecondary: Color(hex: 0xBAD5C8),
    textTertiary: Color(hex: 0x9BB9AB),
    textQuaternary: Color(hex: 0x86A395),
    textDisabled: Color(hex: 0x495D54),
    borderDefault: Color(hex: 0x30453B),
    separator: Color(hex: 0x253930),
    borderStrong: Color(hex: 0x4B665A),
    calendarHoliday: Color(hex: 0xDD9F9A),
    calendarSaturday: Color(hex: 0x98B4D4),
    dangerDefault: Color(hex: 0xE58C83),
    dangerFill: Color(hex: 0xC4675F),
    dangerOnFill: Color(hex: 0xFFFFFF),
    inverseBackground: Color(hex: 0xE8F7F0),
    inverseText: Color(hex: 0x0E1713),
    controlKnob: Color(hex: 0xFFFFFF),
    homeIndicator: Color(hex: 0xD7EAE1),
    scrim: Color(hex: 0x000000, alpha: 0x8C),
    shadowSmall: Color(hex: 0x000000, alpha: 0x40),
    shadowMedium: Color(hex: 0x000000, alpha: 0x59),
    shadowLarge: Color(hex: 0x000000, alpha: 0x80),
    mediaBackground: Color(hex: 0x000000),
    mediaText: Color(hex: 0xFFFFFF),
    mediaTextSecondary: Color(hex: 0xFFFFFF, alpha: 0x73),
    mediaFill: Color(hex: 0xFFFFFF, alpha: 0x29),
    mediaFillFaint: Color(hex: 0xFFFFFF, alpha: 0x0F),
    mediaDim: Color(hex: 0x000000, alpha: 0x52),
    mediaShade: Color(hex: 0x000000, alpha: 0x99),
    mediaWarning: Color(hex: 0xFFD60A),
    accentDefault: Color(hex: 0xE4EEE9),
    accentFill: Color(hex: 0xE4EEE9),
    accentOnFill: Color(hex: 0x242726),
    accentFocus: Color(hex: 0x99A09D),
    accentBorder: Color(hex: 0x717673),
    accentContainer: Color(hex: 0x23332B),
    accentSwitch: Color(hex: 0xCAD4CF),
    calendarOffTint: Color(hex: 0x1B392B),
    calendarNoteMarker: Color(hex: 0x284637),
    marks: [
      MarkColor(name: "テーマカラー", color: Color(hex: 0xE4EEE9), tint: Color(hex: 0x1B392B), noteOnTint: Color(hex: 0x2E5643)),
      MarkColor(name: "からし", color: Color(hex: 0xD1BC87), tint: Color(hex: 0x38311E), noteOnTint: Color(hex: 0x544B32)),
      MarkColor(name: "オレンジ", color: Color(hex: 0xDEB591), tint: Color(hex: 0x3D2E21), noteOnTint: Color(hex: 0x5B4736)),
      MarkColor(name: "テラコッタ", color: Color(hex: 0xE6AF9D), tint: Color(hex: 0x412C26), noteOnTint: Color(hex: 0x60443C)),
      MarkColor(name: "赤", color: Color(hex: 0xF2A89D), tint: Color(hex: 0x402C28), noteOnTint: Color(hex: 0x5F443F)),
      MarkColor(name: "ローズ", color: Color(hex: 0xE4ADB8), tint: Color(hex: 0x402B2F), noteOnTint: Color(hex: 0x5F4348)),
      MarkColor(name: "すみれ", color: Color(hex: 0xD3B0D7), tint: Color(hex: 0x392C3B), noteOnTint: Color(hex: 0x564458)),
      MarkColor(name: "ラベンダー", color: Color(hex: 0xC1B6E3), tint: Color(hex: 0x332F40), noteOnTint: Color(hex: 0x4E485F)),
      MarkColor(name: "藍", color: Color(hex: 0xB2BBE7), tint: Color(hex: 0x2D3042), noteOnTint: Color(hex: 0x464A62)),
      MarkColor(name: "紺", color: Color(hex: 0xC3D0F4), tint: Color(hex: 0x2D313F), noteOnTint: Color(hex: 0x464B5E)),
      MarkColor(name: "青緑", color: Color(hex: 0x9EC8C4), tint: Color(hex: 0x253534), noteOnTint: Color(hex: 0x3B504F)),
      MarkColor(name: "グレー", color: Color(hex: 0xB5C0C8), tint: Color(hex: 0x2F3236), noteOnTint: Color(hex: 0x484C52)),
    ]
  )
}

extension ThemeColors {
  /// As drawn with Increase Contrast on: the quieter roles in a stronger
  /// one's color (design/src/colors.ts, increasedContrast).
  public var increasedContrast: ThemeColors {
    ThemeColors(
      backgroundBase: backgroundBase,
      backgroundCard: backgroundCard,
      backgroundElevated: backgroundElevated,
      fillQuaternary: fillQuaternary,
      fillTertiary: fillSecondary,
      fillSecondary: fillSecondary,
      fillPrimary: fillPrimary,
      textPrimary: textPrimary,
      textSecondary: textSecondary,
      textTertiary: textSecondary,
      textQuaternary: textSecondary,
      textDisabled: textDisabled,
      borderDefault: borderStrong,
      separator: borderStrong,
      borderStrong: borderStrong,
      calendarHoliday: calendarHoliday,
      calendarSaturday: calendarSaturday,
      dangerDefault: dangerDefault,
      dangerFill: dangerFill,
      dangerOnFill: dangerOnFill,
      inverseBackground: inverseBackground,
      inverseText: inverseText,
      controlKnob: controlKnob,
      homeIndicator: homeIndicator,
      scrim: scrim,
      shadowSmall: shadowSmall,
      shadowMedium: shadowMedium,
      shadowLarge: shadowLarge,
      mediaBackground: mediaBackground,
      mediaText: mediaText,
      mediaTextSecondary: mediaTextSecondary,
      mediaFill: mediaFill,
      mediaFillFaint: mediaFillFaint,
      mediaDim: mediaDim,
      mediaShade: mediaShade,
      mediaWarning: mediaWarning,
      accentDefault: accentDefault,
      accentFill: accentFill,
      accentOnFill: accentOnFill,
      accentFocus: accentFocus,
      accentBorder: accentDefault,
      accentContainer: accentContainer,
      accentSwitch: accentSwitch,
      calendarOffTint: calendarOffTint,
      calendarNoteMarker: calendarNoteMarker,
      marks: marks
    )
  }
}

public enum Metrics {
  public static let spacingStep: CGFloat = 4
  public static let dayProportion: CGFloat = 1.341317365269461
  public static let action: CGFloat = 40
  public static let control: CGFloat = 52
  public static let qrCode: CGFloat = 200
  public static let qrCodeShort: CGFloat = 88
  public static let signIn: CGFloat = 50
  public static let touch: CGFloat = 44
  public static let hoverOpacity: Double = 0.12
  public static let pressedOpacity: Double = 0.16
}

/// The corners by size; `full` is a Capsule's.
public enum Radius {
  public static let xxs: CGFloat = 2
  public static let xs: CGFloat = 4
  public static let sm: CGFloat = 8
  public static let md: CGFloat = 12
  public static let lg: CGFloat = 16
  public static let xl: CGFloat = 20
  public static let xxl: CGFloat = 24
  public static let xxxl: CGFloat = 28
  public static let xxxxl: CGFloat = 32
  public static let full: CGFloat = 999
}

/// A shadow by how far a piece floats: `.shadow(color:radius:x:y:)` with
/// radius about half the blur, in the テーマ's color of that name.
public struct Shadow: Sendable {
  public let y: CGFloat
  public let blur: CGFloat
  public let color: any KeyPath<ThemeColors, Color> & Sendable

  public static let lg = Shadow(y: 8, blur: 24, color: \.shadowLarge)
  public static let md = Shadow(y: 4, blur: 14, color: \.shadowMedium)
  public static let sm = Shadow(y: 1, blur: 3, color: \.shadowLarge)
}

/// Google's sign-in button in its guidelines' colors (design/src/sign-in.ts).
public struct GoogleButtonColors: Sendable {
  public let fill: Color
  public let stroke: Color
  public let text: Color

  public static let dark = GoogleButtonColors(fill: Color(hex: 0x131314), stroke: Color(hex: 0x8E918F), text: Color(hex: 0xE3E3E3))
  public static let light = GoogleButtonColors(fill: Color(hex: 0xFFFFFF), stroke: Color(hex: 0x747775), text: Color(hex: 0x1F1F1F))
}

/// Pochical's own motion, for withAnimation.
public enum Springs {
  public static let quick: Animation = .spring(duration: 0.25, bounce: 0)
  public static let standard: Animation = .spring(duration: 0.3, bounce: 0)
}

extension Color {
  fileprivate init(hex: UInt32, alpha: UInt32 = 0xFF) {
    self.init(
      .sRGB,
      red: Double((hex >> 16) & 0xFF) / 255,
      green: Double((hex >> 8) & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255,
      opacity: Double(alpha) / 255
    )
  }
}
