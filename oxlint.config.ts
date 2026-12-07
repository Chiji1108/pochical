import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import vitest from "ultracite/oxlint/vitest";

import { ignorePatterns } from "./lint-ignores.ts";

/** Imports no file may make. */
const restrictedPaths = [
  {
    importNames: ["useReducedMotion"],
    message:
      "It reads the device on the first render, which breaks hydration of pages drawn on the server. Use useReducedMotion from @pochical/prototype/lib/device-media.",
    name: "motion/react",
  },
];

export default defineConfig({
  // Oxlint does not carry `env` through `extends`.
  env: core.env,
  extends: [core, react],
  ignorePatterns,
  options: { typeAware: true },
  overrides: [
    // Vitest rules apply to the server's tests only, until the others meet
    // them (#881).
    ...(vitest.overrides ?? []).map((override) => ({
      ...override,
      files: ["apps/server/test/**/*.test.ts"],
    })),
    {
      // Existing findings in the web apps and the prototype they show,
      // downgraded until the /design prototype settles. Fix a rule's
      // findings, then delete it from this list.
      files: [
        "apps/web/**",
        "apps/design/**",
        "apps/try/**",
        "packages/prototype/**",
      ],
      rules: {
        complexity: "warn",
        "import/newline-after-import": "warn",
        "import/no-cycle": "warn",
        "jsx-a11y/prefer-tag-over-role": "warn",
        "no-await-in-loop": "warn",
        "no-unexpected-multiline": "warn",
        "no-unused-expressions": "warn",
        "no-use-before-define": "warn",
        "no-useless-return": "warn",
        "promise/prefer-await-to-then": "warn",
        "react/hook-use-state": "warn",
        "react/jsx-no-useless-fragment": "warn",
        "react/no-unescaped-entities": "warn",
        "react/refs": "warn",
        "react/set-state-in-effect": "warn",
        "react/style-prop-object": "warn",
        "react/todo": "warn",
        "require-await": "warn",
        "require-unicode-regexp": "warn",
        "sort-keys": "warn",
        "typescript/consistent-return": "warn",
        "typescript/no-confusing-void-expression": "warn",
        "typescript/no-misused-spread": "warn",
        "typescript/no-non-null-assertion": "warn",
        "typescript/no-unsafe-argument": "warn",
        "typescript/no-unsafe-assignment": "warn",
        "typescript/no-unsafe-call": "warn",
        "typescript/no-unsafe-type-assertion": "warn",
        "typescript/prefer-nullish-coalescing": "warn",
        "typescript/strict-boolean-expressions": "warn",
        "typescript/strict-void-return": "warn",
        "unicorn/consistent-function-scoping": "warn",
        "unicorn/no-array-reverse": "warn",
        "unicorn/no-array-sort": "warn",
        "unicorn/prefer-query-selector": "warn",
        "unicorn/prefer-response-static-json": "warn",
      },
    },
    {
      // An Astro component's bare image import is only ever Astro's image
      // object, which astro:assets' <Image> and <Picture> take.
      files: ["apps/web/src/**/*.astro"],
      rules: {
        "no-restricted-imports": ["error", { paths: restrictedPaths }],
      },
    },
    {
      files: ["apps/server/**"],
      globals: { WebSocketPair: "readonly" },
      rules: {
        // Hono's middleware awaits its `next`, which is no Node callback.
        "node/callback-return": ["error", ["callback", "cb"]],
        // The runtime calls these Durable Object handlers on the instance.
        "class-methods-use-this": [
          "error",
          {
            exceptMethods: [
              "alarm",
              "fetch",
              "webSocketClose",
              "webSocketError",
              "webSocketMessage",
            ],
          },
        ],
      },
    },
  ],
  rules: {
    // switch-exhaustiveness-check already covers union switches, and a
    // default case would hide newly added union members from it.
    "default-case": "off",
    // Components and helpers are hoisted function declarations placed below
    // their callers; converting them to arrow constants would break hoisting.
    "func-style": "off",
    "no-restricted-imports": [
      "error",
      {
        paths: restrictedPaths,
        patterns: [
          {
            message:
              "Vite gives a bare image import as its URL and Astro as an image object. Say which one: ?url, ?inline or ?no-inline.",
            regex: "\\.(?:apng|avif|gif|jpe?g|png|svg|tiff|webp)$",
          },
        ],
      },
    ],
    "no-use-before-define": ["error", { functions: false }],
    "react/function-component-definition": "off",
    // Match the existing codebase, which declares object shapes with `type`.
    "typescript/consistent-type-definitions": ["error", "type"],
    // Autofixes that change meaning: the assertion check misses literal
    // widening inside .map() callbacks, and TypeScript requires the explicit
    // `undefined` in calls like useRef<T>(undefined).
    "typescript/no-unnecessary-type-assertion": "off",
    "unicorn/no-useless-undefined": "off",
  },
});
