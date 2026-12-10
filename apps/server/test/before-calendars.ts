// The DOs' tables as they were before calendars (#1314): the User DO's
// as 0028 left them, the Group DO's as 0048 did, each holding the rows it
// held, so a test can run the calendars' migrations again over them.

type Shape = {
  name: string;
  create: string;
  // The columns the old table keeps, and what fills them from the new.
  columns: string;
  from?: string;
  index?: boolean;
};

const HLC = `hlc_counter integer NOT NULL, hlc_device text NOT NULL,
  hlc_ms integer NOT NULL`;

const reshape = (sql: SqlStorage, shapes: Shape[]): void => {
  for (const { columns, create, from, index = true, name } of shapes) {
    sql.exec(`ALTER TABLE ${name} RENAME TO calendared`);
    sql.exec(create);
    sql.exec(
      `INSERT INTO ${name} (${columns}) SELECT ${from ?? columns} FROM calendared`
    );
    sql.exec("DROP TABLE calendared");
    if (index) {
      sql.exec(`CREATE UNIQUE INDEX ${name}_cursor ON ${name} (cursor)`);
    }
  }
};

/** The User DO's days, patterns and orders as 0028 left them, its calendars gone. */
export const userBeforeCalendars = (sql: SqlStorage): void => {
  for (const table of [
    "calendars",
    "calendar_order",
    "calendar_shares",
    "calendar_pushes",
    "calendar_passes",
    "hidden_calendars",
  ]) {
    sql.exec(`DROP TABLE ${table}`);
  }
  const hlc = "hlc_counter, hlc_device, hlc_ms";
  reshape(sql, [
    {
      columns: `cursor, date, field, ${hlc}, value`,
      create: `CREATE TABLE day_fields (cursor integer NOT NULL,
        date text NOT NULL, field integer NOT NULL, ${HLC}, value text,
        PRIMARY KEY(date, field))`,
      name: "day_fields",
    },
    {
      columns: `cursor, data, ${hlc}, id`,
      create: `CREATE TABLE patterns (cursor integer NOT NULL, data text,
        ${HLC}, id text PRIMARY KEY NOT NULL)`,
      name: "patterns",
    },
    {
      columns: `cursor, ${hlc}, id, ids`,
      create: `CREATE TABLE pattern_order (cursor integer NOT NULL, ${HLC},
        id integer PRIMARY KEY NOT NULL, ids text NOT NULL,
        CONSTRAINT pattern_order_single_row CHECK(id = 1))`,
      from: `cursor, ${hlc}, 1, ids`,
      index: false,
      name: "pattern_order",
    },
    {
      columns: `cursor, data, ${hlc}, id`,
      create: `CREATE TABLE repeat_orders (cursor integer NOT NULL,
        data text NOT NULL, ${HLC}, id integer PRIMARY KEY NOT NULL,
        CONSTRAINT repeat_orders_single_row CHECK(id = 1))`,
      from: `cursor, data, ${hlc}, 1`,
      index: false,
      name: "repeat_orders",
    },
    {
      columns: `from_date, ${hlc}`,
      create: `CREATE TABLE order_clears (from_date text PRIMARY KEY NOT NULL,
        ${HLC})`,
      index: false,
      name: "order_clears",
    },
  ]);
};

/**
 * The Group DO's members' days, patterns and orders, and what is kept of
 * them for their lines of shifts changed, as 0048 left them, their
 * calendars gone.
 */
export const groupBeforeCalendars = (sql: SqlStorage): void => {
  sql.exec("DROP TABLE member_calendars");
  sql.exec("DROP TABLE member_pattern_orders");
  sql.exec("ALTER TABLE members DROP COLUMN shown_calendars");
  sql.exec("ALTER TABLE members DROP COLUMN shown_cursor");
  const hlc = "hlc_counter, hlc_device, hlc_ms";
  reshape(sql, [
    {
      columns: `cursor, date, field, ${hlc}, user_id, value`,
      create: `CREATE TABLE member_days (cursor integer NOT NULL,
        date text NOT NULL, field integer NOT NULL, ${HLC},
        user_id text NOT NULL, value text, PRIMARY KEY(user_id, date, field))`,
      name: "member_days",
    },
    {
      columns: `cursor, data, ${hlc}, pattern_id, user_id`,
      create: `CREATE TABLE member_patterns (cursor integer NOT NULL,
        data text, ${HLC}, pattern_id text NOT NULL, user_id text NOT NULL,
        PRIMARY KEY(user_id, pattern_id))`,
      name: "member_patterns",
    },
    {
      columns: `cursor, data, ${hlc}, user_id`,
      create: `CREATE TABLE member_repeat_orders (cursor integer NOT NULL,
        data text NOT NULL, ${HLC}, user_id text PRIMARY KEY NOT NULL)`,
      name: "member_repeat_orders",
    },
    {
      columns: "date, pattern, pattern_data, pushed_at, user_id",
      create: `CREATE TABLE shift_change_before (date text NOT NULL,
        pattern text, pattern_data text, pushed_at integer NOT NULL,
        user_id text NOT NULL, PRIMARY KEY(user_id, date))`,
      index: false,
      name: "shift_change_before",
    },
    {
      columns: "data, pattern_id, pushed_at, user_id",
      create: `CREATE TABLE shift_change_before_patterns (data text,
        pattern_id text NOT NULL, pushed_at integer NOT NULL,
        user_id text NOT NULL, PRIMARY KEY(user_id, pattern_id))`,
      index: false,
      name: "shift_change_before_patterns",
    },
    {
      columns: "data, pushed_at, user_id",
      create: `CREATE TABLE shift_change_before_orders (data text,
        pushed_at integer NOT NULL, user_id text PRIMARY KEY NOT NULL)`,
      index: false,
      name: "shift_change_before_orders",
    },
  ]);
};
