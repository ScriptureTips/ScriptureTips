/**
 * Email text, in New Zealand English (the default locale, AGENTS.md). Other interface languages
 * come with volunteer UI translation (vision §10); the user's locale picks the text then.
 *
 * `optOut` is where someone who didn't ask for the email can tell us (the page for people, the
 * endpoint for mail programs' one-click unsubscribe button). It is left out for an address that
 * has an account: the person asked for the email by signing in, and an account is closed, not
 * opted out of (which is also all NZ's spam rules ask of us).
 */
export const signInEmail = (
  code: string,
  minutes: number,
  optOut: { page: string; endpoint: string } | null,
) => ({
  subject: "Your ScriptureTips sign-in code",
  text: [
    `Your sign-in code is ${code}.`,
    "",
    `It works once, within the next ${minutes} minutes.`,
    "",
    "If you didn't ask to sign in, you can ignore this email. Nobody can sign in without the code.",
    ...(optOut
      ? [
          "",
          "Didn't ask for this? Let us know and we'll make sure it doesn't happen again:",
          optOut.page,
        ]
      : []),
  ].join("\n"),
  headers: optOut
    ? {
        "List-Unsubscribe": `<${optOut.endpoint}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      }
    : {},
});
