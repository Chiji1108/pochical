import { formatPeriodStart, periodStarts } from "../lib/design-days";
import { List, ListRow } from "./design-list";
import { MenuPicker, PullDownMenu } from "./design-menu";
import { useCalendarPeriod } from "./design-pages";
import { Note, Section } from "./design-ui";

// A calendar of shifts' シフトの期間 (spec/calendar.md, The shift period),
// in its own settings (#1314). Most people's shifts come by the month, so
// it starts as the month; a workplace closing on its own day picks the
// day its shifts start.
export function PeriodSection({ id }: { id: string }) {
  const { start, set } = useCalendarPeriod(id);
  return (
    <>
      <Section title="シフトの期間">
        <List>
          <ListRow
            control={
              <PullDownMenu label={formatPeriodStart(start)}>
                <MenuPicker
                  onValueChange={(value) => {
                    set(Number(value));
                  }}
                  options={periodStarts.map((day) => ({
                    label: formatPeriodStart(day),
                    value: String(day),
                  }))}
                  value={String(start)}
                />
              </PullDownMenu>
            }
            label="1ページの期間"
          />
        </List>
      </Section>
      <Note>
        シフトが15日から翌月14日の分で出るなら「15日〜翌月14日」に。このカレンダーの1ページ、お休みの数、画像と端末カレンダーへの保存が、この期間になります。
      </Note>
    </>
  );
}
