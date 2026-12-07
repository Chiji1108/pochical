import { holidayName } from "../components/design-week";
import { guessLook, sampleLooks } from "../components/shift-mark";
import type { Look } from "../components/shift-mark";
import { siteOf } from "./chat-text";
import { addDays, dateKey, dayMilliseconds } from "./design-days";
import { everyoneOff, groupChat, memberPatternOf } from "./design-group-data";
import type {
  Chat,
  GroupSummary,
  LinkPreview,
  Member,
  MemberPattern,
} from "./design-group-data";
import { presetList } from "./design-patterns";
import type { Photo } from "./design-sample-photos";
import { sampleRosterPhoto } from "./design-sample-photos";
import { sampleShiftNotice } from "./design-shift-notice";
import { designToday } from "./design-today";
import { drawings } from "./drawings";
import { STORE_SCENE } from "./store-scene";
import { firstCharacter } from "./text-limits";

// The prototype's sample person's world: the people in their groups, with
// shifts that go round, the groups themselves, their chats, and the pages
// their links lead to. Made up, on names kept for examples.

function pattern(
  id: string,
  name: string,
  look: Partial<Look> & Pick<Look, "icon" | "emoji" | "color">,
  extra: { time?: string; off?: boolean } = {}
): MemberPattern {
  return {
    id,
    look: {
      color: look.color,
      emoji: look.emoji,
      icon: look.icon,
      symbol: look.symbol ?? firstCharacter(name),
    },
    name,
    off: extra.off ?? false,
    time: extra.time,
  };
}

const restPattern = pattern(
  "off",
  "休み",
  { color: 0, emoji: "🌿", icon: "leaf" },
  { off: true }
);

function isWeekend(date: Date) {
  return date.getDay() === 0 || date.getDay() === 6;
}

// Sample profile pictures: Unsplash photos served by picsum.photos.
export function samplePhoto(id: number) {
  // Large enough to look at on its own, not only as a small avatar.
  return `https://picsum.photos/id/${id}/512/512`;
}

// Days from a fixed Sunday, for members whose shifts go round in order.
function dayNumber(date: Date) {
  const base = Date.UTC(2026, 0, 4);
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((day - base) / dayMilliseconds);
}

export const partner: Member = {
  id: "yuki",
  name: "ゆうき",
  patterns: [
    pattern(
      "office",
      "出勤",
      { color: 9, emoji: "💼", icon: "briefcase" },
      { time: "9:00 – 18:00" }
    ),
    pattern(
      "home",
      "在宅",
      { color: 10, emoji: "🏠", icon: "house" },
      { time: "9:00 – 18:00" }
    ),
    restPattern,
  ],
  photo: samplePhoto(1005),
  shiftOn: (date) => {
    if (isWeekend(date) || holidayName(date)) {
      return "off";
    }
    return date.getDay() === 3 ? "home" : "office";
  },
  style: sampleLooks.pop,
};

export const mother: Member = {
  id: "mother",
  name: "お母さん",
  patterns: [
    pattern(
      "part",
      "パート",
      { color: 2, emoji: "🛒", icon: "shoppingBag" },
      { time: "10:00 – 15:00" }
    ),
    restPattern,
  ],
  photo: samplePhoto(429),
  shiftOn: (date) =>
    [1, 3, 5].includes(date.getDay()) && !holidayName(date) ? "part" : "off",
  // Fridays run on until 17:00.
  changeOn: (date) =>
    date.getDay() === 5 && !holidayName(date)
      ? { early: false, late: true, time: "10:00 – 17:00" }
      : undefined,
  style: sampleLooks.roster,
};

const nurseOrder = ["day", "day", "night", "after", "off", "off"] as const;

// A nurse on the 日勤・夜勤 order, made afresh for each use: the ward's
// classmates and some cousins are her with another name and offset.
export const misaki = (): Member => ({
  id: "misaki",
  name: "みさき",
  patterns: presetList(["day", "night", "after", "off"]).map(memberPatternOf),
  photo: samplePhoto(823),
  shiftOn: (date) => nurseOrder[(dayNumber(date) + 3) % nurseOrder.length],
  // Now and then a 日勤 runs late or starts early.
  changeOn: (date) => {
    const shift = nurseOrder[(dayNumber(date) + 3) % nurseOrder.length];
    if (shift !== "day") {
      return;
    }
    if (dayNumber(date) % 5 === 0) {
      return { early: false, late: true, time: "9:00 – 20:00" };
    }
    if (dayNumber(date) % 7 === 0) {
      return { early: true, late: false, time: "8:00 – 18:00" };
    }
  },
  style: sampleLooks.minimal,
});

// あや made レッスン herself and never picked a look, so it has what the
// name alone gives it.
export const aya = (): Member => ({
  id: "aya",
  name: "あや",
  patterns: [
    pattern(
      "early",
      "早番",
      { color: 1, emoji: "🌤️", icon: "cloudSun" },
      { time: "7:00 – 16:00" }
    ),
    pattern(
      "late",
      "遅番",
      { color: 5, emoji: "🌇", icon: "cloudMoon" },
      { time: "13:00 – 22:00" }
    ),
    pattern("lesson", "レッスン", { ...guessLook("レッスン"), color: 6 }),
    restPattern,
  ],
  shiftOn: (date) => {
    const order = ["early", "early", "late", "late", "off", "lesson", "off"];
    return order[(dayNumber(date) + 3) % order.length];
  },
  style: sampleLooks.roster,
});

// Nurses from the same year, each on the same order at a different point.
export const classmates = (): Member[] =>
  (
    [
      ["haruka", "はるか", 0, 1025, "natural"],
      ["ren", "れん", 1, 237, "pop"],
      ["mei", "めい", 2, 0, "roster"],
      ["sota", "そうた", 4, 669, "minimal"],
      ["yui", "ゆい", 5, 1062, "roster"],
    ] as const
  ).map(([id, name, offset, photo, preset]) => ({
    ...misaki(),
    id,
    name,
    photo: photo ? samplePhoto(photo) : undefined,
    shiftOn: (date: Date) =>
      nurseOrder[(dayNumber(date) + offset) % nurseOrder.length],
    style: sampleLooks[preset],
  }));

// The cousins' group the sample invitation is for; ゆうき, who sent it,
// is the same person as in 家族. Five, more than the invitation names, so
// it shows ほか◯人 as a family's group usually would.
export const cousins = (): Member[] => [
  partner,
  {
    ...misaki(),
    id: "akari",
    name: "あかり",
    photo: undefined,
    shiftOn: (date: Date) =>
      nurseOrder[(dayNumber(date) + 1) % nurseOrder.length],
    style: sampleLooks.pop,
  },
  {
    ...mother,
    id: "cousin-riku",
    name: "りく",
    photo: undefined,
    style: sampleLooks.minimal,
  },
  ...(
    [
      ["cousin-sota", "そうた", 2, 1012, "pop"],
      ["cousin-yui", "ゆい", 5, 0, "natural"],
    ] as const
  ).map(([id, name, offset, photo, preset]) => ({
    ...misaki(),
    id,
    name,
    photo: photo ? samplePhoto(photo) : undefined,
    shiftOn: (date: Date) =>
      nurseOrder[(dayNumber(date) + offset) % nurseOrder.length],
    style: sampleLooks[preset],
  })),
];

// Old school friends in all kinds of work: a group too wide for 一覧.
export const schoolFriends = (): Member[] => [
  ...(
    [
      ["kana", "かな", 0, 1027, "natural"],
      ["riku", "りく", 2, 1074, "minimal"],
    ] as const
  ).map(([id, name, offset, photo, preset]) => ({
    ...misaki(),
    id,
    name,
    photo: samplePhoto(photo),
    shiftOn: (date: Date) =>
      nurseOrder[(dayNumber(date) + offset) % nurseOrder.length],
    style: sampleLooks[preset],
  })),
  ...(
    [
      ["shun", "しゅん", 1012, "pop"],
      ["nana", "なな", 0, "minimal"],
      ["taichi", "たいち", 1084, "roster"],
    ] as const
  ).map(([id, name, photo, preset]) => ({
    ...partner,
    id,
    name,
    photo: photo ? samplePhoto(photo) : undefined,
    style: sampleLooks[preset],
  })),
  ...[
    ["mio", "みお", 1, 64],
    ["kaito", "かいと", 4, 0],
  ].map(([id, name, offset, photo]) => ({
    ...aya(),
    id: String(id),
    name: String(name),
    photo: photo ? samplePhoto(Number(photo)) : undefined,
    shiftOn: (date: Date) => {
      const order = ["early", "early", "late", "late", "off", "lesson", "off"];
      return order[(dayNumber(date) + Number(offset)) % order.length];
    },
  })),
  {
    ...mother,
    id: "sakiko",
    name: "さきこ",
    photo: samplePhoto(1080),
    style: sampleLooks.roster,
  },
];

// One of the faces' drawings the apps offer (design/src/drawings), as a
// sample person's photo.
const drawingOf = (id: (typeof drawings)[number]["id"]) =>
  drawings.find((drawing) => drawing.id === id)?.src;

// 職場のみんな: the group the stores' screenshots are photographed in,
// which the site's top page shows too. Its name, its people with their
// faces and what they say are the scene's (STORE_SCENE), which the seed of
// the stores' screenshots reads too; their shifts are the sample's own,
// on the prototype's today, where the seed arranges its people's from the
// day it runs: three on 二交代制, each one's eight days ending on the same
// two days off, the days everyone is off.
const atWork = STORE_SCENE.coworkers;
const [tanaka, kobayashi, mori] = atWork.people;
const workplaceRounds = [
  ["tanaka", tanaka, "day night after off day day off off"],
  ["kobayashi", kobayashi, "night after off day day day off off"],
  ["mori", mori, "day day off night after day off off"],
] as const;

export const workplace = (): Member[] =>
  workplaceRounds.map(([id, { name, photo }, shifts]) => {
    const round = shifts.split(" ");
    return {
      id,
      name,
      patterns: presetList(["day", "night", "after", "off"]).map(
        memberPatternOf
      ),
      photo: drawingOf(photo),
      shiftOn: (date: Date) => round[(dayNumber(date) + 5) % round.length],
    };
  });

// How the sample person is in it: by her family name, her photo kept
// private, as in her ward's.
export const workplaceGroup: GroupSummary = {
  id: "workplace",
  mark: { emoji: atWork.emoji, kind: "emoji" },
  mine: { name: "佐藤", noPhoto: true },
  name: atWork.name,
};

// 学生時代の友だち: the other group of the scene, which the site's top
// page shows in its shift table. The first two of the scene's three
// friends, あや and みさき, with the scene's faces and the samples' own
// shifts: a table of four columns runs past a phone's width.
const fromSchool = STORE_SCENE.friends;

export const oldFriendsGroup: GroupSummary = {
  id: "old-friends",
  mark: { emoji: fromSchool.emoji, kind: "emoji" },
  // As the stores' picture has her there: the scene's name and drawing,
  // which need no other site to be reached, as a sample photo does.
  mine: {
    name: fromSchool.me.name,
    photo: drawingOf(fromSchool.me.photo),
  },
  name: fromSchool.name,
};

const oldFriends = (): Member[] => {
  const [first, second] = fromSchool.people;
  return [
    { ...aya(), name: first.name, photo: drawingOf(first.photo) },
    { ...misaki(), name: second.name, photo: drawingOf(second.photo) },
  ];
};

// The days of the week ahead when the three are off: the ones put to the
// vote.
const workplaceOff = Array.from({ length: 7 }, (_, index) =>
  addDays(designToday, index + 1)
).filter((date) => everyoneOff(workplace(), date));

// A page's picture for a sample link: an Unsplash photo from
// picsum.photos, at the 1.91:1 that pages give for previews.
function samplePagePicture(id: number) {
  return `https://picsum.photos/id/${id}/600/314`;
}

const cafePreview: LinkPreview = {
  image: samplePagePicture(431),
  site: "cafe-komorebi.example",
  title: "cafe こもれび｜季節のケーキと自家焙煎コーヒー",
  url: "https://cafe-komorebi.example/menu",
};

// The pages the sample links lead to. They are made up, on names kept
// for examples, so /design shows no real shop.
const samplePreviews: LinkPreview[] = [
  cafePreview,
  {
    image: samplePagePicture(292),
    site: "maruyama-yakiniku.example",
    title: "焼肉まるやま 駅前店｜ネット予約",
    url: "https://maruyama-yakiniku.example/",
  },
];

// The preview for a link, as the server would read it: a sample page, or
// for any other link a page that gives no title or picture, which shows
// its address in place of a title.
export function previewOf(url: string): LinkPreview {
  return (
    samplePreviews.find((sample) => sample.url === url) ?? {
      site: siteOf(url),
      title: url.replace(/^https?:\/\//iu, ""),
      url,
    }
  );
}

// Unsplash photos from picsum.photos, by id and size.
const picsumPhotos = (photos: [number, number, number][]): Photo[] =>
  photos.map(([photo, width, height]) => ({
    height,
    src: `https://picsum.photos/id/${photo}/${width}/${height}`,
    width,
  }));

export const sampleChats: Record<string, Chat> = {
  "family:group": {
    messages: [
      // お母さん entering October yesterday, a line of shifts changed
      // that only fills days (#1316).
      {
        content: {
          changes: [1, 2, 3, 4, 5, 6].map((day, index) => ({
            after: ["休み", "パート", "休み", "休み", "パート", "休み"][index],
            date: new Date(2026, 9, day),
          })),
          kind: "shifts",
        },
        from: "mother",
        id: "f0s",
        time: "19:10",
        when: "昨日",
      },
      // ゆうき taking a day of October off this morning.
      {
        content: {
          changes: [
            { after: "休み", before: "出勤", date: new Date(2026, 9, 3) },
          ],
          kind: "shifts",
        },
        from: "yuki",
        id: "f1s",
        time: "9:15",
        when: "今日",
      },
      // An invitation whose link was remade since, so it no longer works.
      {
        content: {
          kind: "words",
          text: "いとこ会のグループ作ったよ！\nhttps://pochical.app/invite/Toko2ab9",
        },
        from: "yuki",
        id: "f0",
        time: "18:40",
        when: "昨日",
      },
      {
        content: {
          kind: "words",
          text: "週末、みんなでご飯行かない？行ける日を押してね",
        },
        from: "mother",
        id: "f1",
        reactions: [{ by: ["yuki"], emoji: "👍" }],
        time: "19:02",
        when: "昨日",
      },
      // The days put to the vote, settled on the one everyone is off and
      // pinned over the chat: what the landing page shows of the chat.
      {
        content: {
          days: [
            new Date(2026, 8, 26),
            new Date(2026, 8, 27),
            new Date(2026, 9, 3),
          ],
          decided: "2026-09-27",
          kind: "poll",
          votes: {
            "2026-09-26": ["mother"],
            "2026-09-27": ["mother", "yuki", "me"],
            "2026-10-03": ["yuki"],
          },
        },
        from: "mother",
        id: "f1p",
        pinned: 1,
        reactions: [{ by: ["yuki", "me"], emoji: "🎉" }],
        time: "19:03",
        when: "昨日",
      },
      {
        content: { kind: "words", text: "いいね！焼肉がいいな" },
        from: "yuki",
        id: "f2",
        time: "19:10",
        when: "昨日",
      },
      // Photos sent at once, drawn as one album (spec/chat.md, Albums).
      {
        content: {
          kind: "photos",
          photos: picsumPhotos([
            [102, 640, 480],
            [1080, 480, 640],
            [312, 640, 480],
            [425, 640, 640],
          ]),
        },
        from: "yuki",
        id: "f3",
        time: "19:11",
        when: "昨日",
      },
      {
        content: {
          kind: "words",
          text: "27日楽しみ！前の日が明けじゃないから元気なはず",
        },
        from: "me",
        id: "f4",
        replyTo: "f1p",
        time: "8:15",
        when: "今日",
      },
      {
        content: { kind: "words", text: "じゃあお店予約しとくね" },
        from: "mother",
        id: "f5",
        reactions: [
          { by: ["me"], emoji: "🙏" },
          { by: ["yuki"], emoji: "❤️" },
        ],
        time: "9:40",
        when: "今日",
      },
      {
        content: { kind: "words", text: "何時にする？" },
        from: "yuki",
        id: "f6",
        replyTo: "f5",
        time: "9:52",
        when: "今日",
      },
      {
        content: { kind: "words", text: "18時でどう？焼肉にしたよ" },
        from: "mother",
        id: "f7",
        replyTo: "f6",
        time: "10:03",
        when: "今日",
      },
      {
        content: { kind: "photos", photos: picsumPhotos([[292, 640, 480]]) },
        // A second photo in the chat, so the one opened large swipes to
        // the next (spec/chat.md, Photos).
        from: "mother",
        id: "f7p",
        time: "10:04",
        when: "今日",
      },
      {
        content: { kind: "photos", photos: [sampleRosterPhoto()] },
        from: "yuki",
        id: "f8",
        time: "10:20",
        when: "今日",
      },
      {
        content: {
          kind: "words",
          text: "10月の勤務表出た！マーカーのとこが私",
        },
        from: "yuki",
        id: "f9",
        time: "10:20",
        when: "今日",
      },
      {
        content: {
          kind: "words",
          text: "いとこ会のリンク作り直したから、こっちから入って〜\nhttps://pochical.app/invite/Toko2345",
        },
        from: "yuki",
        id: "f10",
        time: "10:24",
        when: "今日",
      },
      // Her shifts changed tonight, as she pressed 完了 (#1316).
      {
        content: { changes: sampleShiftNotice.changes, kind: "shifts" },
        from: "yuki",
        id: "f11",
        time: "22:00",
        when: "今日",
      },
    ],
    unread: 5,
  },
  "family:yuki": {
    messages: [
      {
        content: { kind: "words", text: "明日って夜勤だっけ？" },
        from: "yuki",
        id: "y1",
        time: "22:31",
        when: "昨日",
      },
      {
        content: { kind: "words", text: "ううん、明日は休み。夜ごはん作るね" },
        from: "me",
        id: "y2",
        reactions: [{ by: ["yuki"], emoji: "❤️" }],
        replyTo: "y1",
        time: "22:40",
        when: "昨日",
      },
      {
        content: { kind: "words", text: "🍛🍛😋" },
        from: "yuki",
        id: "y3",
        reactions: [{ by: ["me"], emoji: "😂" }],
        time: "22:41",
        when: "昨日",
      },
      {
        content: { kind: "words", text: "👌" },
        from: "me",
        id: "y4",
        time: "22:42",
        when: "昨日",
      },
    ],
    unread: 0,
  },

  "friends:group": {
    messages: [
      // A long message, folded past ten lines until 続きを読む.
      {
        content: {
          kind: "words",
          text: "来月の旅行の件、いろいろ調べてみたからまとめるね！\n\n行き先は前に話してた箱根がいいかなと思ってる。新宿からロマンスカーで1時間半くらいだし、夜勤明けでも寝てれば着くのがありがたい。\n\n宿は温泉付きの旅館を2つ見つけたよ。1つ目は駅から近くて、部屋に露天風呂がついてるところ。少し高いけど、せっかくだしアリかなと思ってる。2つ目は山の上のほうで、送迎バスがあるところ。夕ごはんがすごく評判いいみたい。\n\n日程は、みんなの休みが合いそうなところを下に送るから、行けそうな日に返事してほしい！\n\n持ち物は、浴衣は宿で借りられるから、着替えと歩きやすい靴くらいで大丈夫そう。あと美術館にも行きたいから、行きたい人は教えてね。\n\n予算は1人2万円くらいで考えてるけど、もっと抑えたい人がいたら遠慮なく言ってね。",
        },
        from: "misaki",
        id: "n-1",
        time: "21:40",
        when: "昨日",
      },
      // Ten days shared: the card keeps to a week of rows.
      {
        content: {
          days: Array.from(
            { length: 10 },
            (_, index) => new Date(2026, 9, 5 + index)
          ),
          kind: "days",
        },
        from: "misaki",
        id: "n0",
        time: "21:41",
        when: "昨日",
      },
      {
        content: {
          days: [new Date(2026, 8, 14), new Date(2026, 8, 21)],
          kind: "days",
        },
        from: "misaki",
        id: "n1",
        time: "12:05",
        when: "今日",
      },
      {
        content: { kind: "words", text: "14日と21日、みんな休みじゃん！" },
        from: "misaki",
        id: "n2",
        reactions: [{ by: ["aya", "me"], emoji: "😮" }],
        time: "12:05",
        when: "今日",
      },
      {
        content: {
          kind: "words",
          text: "21日カフェ行こ〜。14日はレッスンの後ならいける",
        },
        from: "aya",
        id: "n3",
        replyTo: "n2",
        time: "12:20",
        when: "今日",
      },
      {
        // First 22日, then changed: 21日 is the day everyone is off.
        content: { edited: true, kind: "words", text: "21日にしよ！" },
        from: "misaki",
        id: "n4",
        reactions: [{ by: ["aya"], emoji: "👍" }],
        // What was decided, kept over the chat.
        pinned: 1,
        replyTo: "n3",
        time: "12:24",
        when: "今日",
      },
      {
        content: {
          kind: "words",
          link: cafePreview,
          text: `ここ気になってた！\n${cafePreview.url}`,
        },
        from: "aya",
        id: "n5",
        time: "12:31",
        when: "今日",
      },
    ],
    unread: 4,
  },
  // Nine in all, so shared days have to fit more people than a bubble
  // holds across.
  "school:group": {
    messages: [
      {
        content: { kind: "notice", text: "さきこがグループに参加しました" },
        from: "sakiko",
        id: "s0",
        time: "20:02",
        when: "昨日",
      },
      {
        content: { kind: "words", text: "10月に一回集まりたいね！" },
        from: "kana",
        id: "s1",
        time: "20:14",
        when: "昨日",
      },
      {
        content: { days: [new Date(2026, 9, 3)], kind: "days" },
        from: "kana",
        id: "s2",
        time: "20:15",
        when: "昨日",
      },
      {
        content: {
          days: [
            new Date(2026, 9, 10),
            new Date(2026, 9, 11),
            new Date(2026, 9, 12),
          ],
          kind: "days",
        },
        from: "me",
        id: "s3",
        time: "21:02",
        when: "昨日",
      },
      {
        content: {
          days: [
            new Date(2026, 9, 18),
            new Date(2026, 9, 24),
            new Date(2026, 9, 25),
            new Date(2026, 9, 31),
            new Date(2026, 10, 1),
            new Date(2026, 10, 7),
            new Date(2026, 10, 8),
            new Date(2026, 10, 14),
          ],
          kind: "days",
        },
        from: "riku",
        id: "s4",
        time: "8:40",
        when: "今日",
      },
      {
        content: {
          kind: "words",
          text: "<@me> 11日ならみんな来れそう！その日でいい？",
        },
        from: "kana",
        id: "s5",
        replyTo: "s3",
        time: "9:15",
        when: "今日",
      },
    ],
    unread: 2,
  },
  // Six in all, so reactions run from one face to a count. けんた, who
  // moved to another ward, has left it.
  "ward:group": {
    messages: [
      {
        content: { kind: "notice", text: "けんたがグループを抜けました" },
        from: "kenta",
        id: "w0",
        time: "17:12",
        when: "昨日",
      },
      {
        content: { kind: "words", text: "来月の勤務表出たね！" },
        from: "haruka",
        id: "w1",
        reactions: [{ by: ["ren", "mei", "sota", "yui"], emoji: "👀" }],
        time: "17:30",
        when: "昨日",
      },
      {
        content: {
          kind: "words",
          text: "12日の夜勤、誰か代わってくれる人いないかな…",
        },
        from: "ren",
        id: "w2",
        reactions: [{ by: ["haruka"], emoji: "🥲" }],
        time: "17:42",
        when: "昨日",
      },
      {
        content: { kind: "unsent" },
        from: "ren",
        id: "w2u",
        time: "17:43",
        when: "昨日",
      },
      {
        content: { kind: "words", text: "わたし代われるよ！" },
        from: "me",
        id: "w3",
        reactions: [
          { by: ["ren"], emoji: "❤️" },
          { by: ["haruka", "yui", "mei"], emoji: "🙏" },
        ],
        replyTo: "w2",
        time: "18:05",
        when: "昨日",
      },
      {
        content: { kind: "words", text: "久しぶりに同期会しよう！" },
        from: "sota",
        id: "w4",
        reactions: [
          { by: ["haruka", "ren", "mei", "yui", "me"], emoji: "🎉" },
          { by: ["ren", "mei"], emoji: "🍻" },
        ],
        time: "12:10",
        when: "今日",
      },
      {
        content: {
          days: [
            new Date(2026, 9, 16),
            new Date(2026, 9, 17),
            new Date(2026, 9, 23),
          ],
          kind: "poll",
          votes: {
            "2026-10-16": ["sota", "haruka", "ren"],
            "2026-10-17": ["sota", "mei"],
            "2026-10-23": ["haruka", "yui"],
          },
        },
        from: "sota",
        id: "w5",
        time: "12:12",
        when: "今日",
      },
    ],
    unread: 2,
  },
  // The scene's chat (STORE_SCENE) from the question to the vote, which
  // is what the phone holds without scrolling: the greetings before it,
  // the photos of what was left in the break room and their line, which
  // the stores' picture has above, are left out.
  "workplace:group": {
    messages: [
      {
        content: {
          kind: "words",
          text: atWork.says.asked,
        },
        from: "kobayashi",
        id: "c1",
        time: "9:36",
        when: "今日",
      },
      {
        content: {
          kind: "words",
          text: atWork.says.found,
        },
        from: "mori",
        id: "c2",
        reactions: [{ by: ["tanaka"], emoji: "👍" }],
        time: "9:37",
        when: "今日",
      },
      {
        content: {
          kind: "words",
          text: atWork.says.meal,
        },
        from: "tanaka",
        id: "c3",
        time: "9:38",
        when: "今日",
      },
      // 森 can come on every day, 小林 on the last.
      {
        content: {
          days: workplaceOff,
          kind: "poll",
          votes: Object.fromEntries(
            workplaceOff.map((date, index) => [
              dateKey(date),
              index === workplaceOff.length - 1
                ? ["mori", "kobayashi"]
                : ["mori"],
            ])
          ),
        },
        from: "tanaka",
        id: "c4",
        time: "9:39",
        when: "今日",
      },
    ],
    unread: 0,
  },
  "friends:misaki": {
    messages: [
      {
        content: { kind: "words", text: "来月の希望休、もう出した？" },
        from: "misaki",
        id: "m1",
        time: "18:12",
        when: "月曜",
      },
    ],
    unread: 1,
  },
};

// The sample groups' other members, by group id: the four the sample
// person is in, the cousins' group of the sample invitation, and
// 職場のみんな and 学生時代の友だち. A group
// made on /design starts with no one else.
export function sampleOthers(groupId: string): Member[] {
  switch (groupId) {
    case "family": {
      return [partner, mother];
    }
    case "friends": {
      return [misaki(), aya()];
    }
    case "ward": {
      return classmates();
    }
    case "school": {
      return schoolFriends();
    }
    case "cousins": {
      return cousins();
    }
    case workplaceGroup.id: {
      return workplace();
    }
    case oldFriendsGroup.id: {
      return oldFriends();
    }
    default: {
      return [];
    }
  }
}

// The groups the sample person is in.
export function sampleGroups(): GroupSummary[] {
  return [
    {
      id: "family",
      name: "家族",
      // The family dog, as the family group's picture.
      mark: { kind: "photo", photo: samplePhoto(237) },
    },
    {
      id: "friends",
      mark: { emoji: "🌷", kind: "emoji" },
      name: "看護学校の友達",
    },
    {
      id: "ward",
      name: "3階東病棟 2024年入職の同期",
      // At work she goes by her family name and keeps her photo private.
      mine: { name: "佐藤", noPhoto: true },
      mark: { color: 10, icon: "hospital", kind: "icon" },
    },
    {
      id: "school",
      mark: { color: 3, kind: "letter", text: "高" },
      // Nine of them and lively, so its group chat is turned off; a line
      // that mentions her still comes through.
      mutedChats: [groupChat],
      name: "高校の同級生",
    },
  ];
}
