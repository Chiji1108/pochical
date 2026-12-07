import * as z from "zod";

/** Text read as JSON: what it holds, or an issue when it is not JSON. */
const JsonText = z.string().transform((text, ctx): unknown => {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    ctx.issues.push({
      code: "invalid_format",
      format: "json",
      input: text,
      message: "Not JSON",
    });
    return z.NEVER;
  }
});

/**
 * JSON's text holding what `schema` takes: parsing it reads the JSON and
 * checks it, text that is not JSON failing as a value of another shape
 * does.
 */
export const jsonOf = <T extends z.ZodType>(schema: T) => JsonText.pipe(schema);

/**
 * A field that is read when it is of `schema`'s kind and is as good as
 * missing otherwise, as a field of an answer from elsewhere may be.
 */
export const maybe = <T extends z.ZodType>(schema: T) =>
  schema.optional().catch(undefined);

/** A list of what `schema` takes, any other item in it passed over. */
export const listOf = <T extends z.ZodType>(schema: T) =>
  z
    .array(maybe(schema))
    .transform((items) =>
      items.filter((item): item is z.output<T> => item !== undefined)
    );
