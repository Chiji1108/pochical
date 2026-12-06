import { css } from "@pochical/styled-system/css";
import { env } from "cloudflare:workers";

import {
  card,
  Empty,
  numeric,
  page,
  PageHeader,
  sectionTitle,
  Stat,
  stats,
  table,
} from "../ui";
import type { Route } from "./+types/numbers";

// How many people have their shifts in, how those who signed up each week
// went on, and how many groups took a second person, counted as the page
// opens (spec/admin.md, 数字).
export const loader = async () => await env.SERVER.numbers();

const section = css({ display: "flex", flexDirection: "column", gap: "3" });

/** "2026-12" as 2026年12月. */
const monthName = (month: string): string => {
  const [year = "", of = ""] = month.split("-");
  return `${year}年${Number(of)}月`;
};

/** A count, and how much of `whole` it is. */
function Share({ count, whole }: { count: number; whole: number }) {
  return (
    <span className={numeric}>
      {count}
      {whole === 0 ? null : (
        <span className={css({ color: "text.tertiary" })}>
          {`（${Math.round((count / whole) * 100)}%）`}
        </span>
      )}
    </span>
  );
}

export default function Numbers({ loaderData: numbers }: Route.ComponentProps) {
  const { groups, months, users, weeks } = numbers;
  // The latest is the month after this.
  const [, thisMonth] = months;
  return (
    <main className={page}>
      <PageHeader
        description="開いたときに数えた、今の数字です。人数だけを数え、入力の中身は読みません。"
        title="数字"
      />
      <div className={stats}>
        <Stat
          detail="アプリを開いたことのある人"
          name="ユーザー"
          value={users}
        />
        <Stat
          detail={
            thisMonth === undefined ? undefined : monthName(thisMonth.month)
          }
          name="今月のシフトがある人"
          value={thisMonth?.withShifts ?? 0}
        />
        <Stat
          detail={`2人以上のグループ ${groups.two + groups.more}`}
          name="招待で入った人"
          value={groups.joined}
        />
      </div>
      <section className={section}>
        <h2 className={sectionTitle}>月ごと</h2>
        <div className={card}>
          {months.length === 0 ? (
            <Empty>まだ誰もいません。</Empty>
          ) : (
            <table className={table}>
              <thead>
                <tr>
                  <th>月</th>
                  <th>シフトがある人</th>
                </tr>
              </thead>
              <tbody>
                {months.map(({ month, withShifts }) => (
                  <tr key={month}>
                    <td>{monthName(month)}</td>
                    <td>
                      <Share count={withShifts} whole={users} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <p className={css({ color: "text.tertiary", fontSize: "xs" })}>
          その月に1日でもシフトがある人です。入力した日のほか、繰り返しで入る日も数えます。割合は今のユーザー全体に対してです。
        </p>
      </section>
      <section className={section}>
        <h2 className={sectionTitle}>登録した週ごと</h2>
        <div className={card}>
          {weeks.length === 0 ? (
            <Empty>まだ誰もいません。</Empty>
          ) : (
            <table className={table}>
              <thead>
                <tr>
                  <th>週（月曜から）</th>
                  <th>登録</th>
                  <th>シフトを入れた</th>
                  <th>翌月の分もある</th>
                  <th>グループにいる</th>
                </tr>
              </thead>
              <tbody>
                {weeks.map((week) => (
                  <tr key={week.from}>
                    <td className={numeric}>{week.from}</td>
                    <td className={numeric}>{week.signedUp}</td>
                    <td>
                      <Share count={week.withShifts} whole={week.signedUp} />
                    </td>
                    <td>
                      <Share count={week.withNextMonth} whole={week.signedUp} />
                    </td>
                    <td>
                      <Share count={week.inGroup} whole={week.signedUp} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <p className={css({ color: "text.tertiary", fontSize: "xs" })}>
          「翌月の分もある」は、登録した月の次の月にシフトがある人です。その月が近づくまでは少なく出ます。アカウントを消した人は数に入りません。
        </p>
      </section>
      <section className={section}>
        <h2 className={sectionTitle}>グループ</h2>
        <div className={card}>
          <table className={table}>
            <tbody>
              <tr>
                <th>1人だけ</th>
                <td className={numeric}>{groups.alone}</td>
              </tr>
              <tr>
                <th>2人</th>
                <td className={numeric}>{groups.two}</td>
              </tr>
              <tr>
                <th>3人以上</th>
                <td className={numeric}>{groups.more}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
