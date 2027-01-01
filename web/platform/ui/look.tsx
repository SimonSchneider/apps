import type { Look } from "../app.ts";

/** How most apps look where the shared code draws something. Their style.css has these classes. */
export const usualLook: Pick<Look, "classes" | "Section" | "date"> = {
  // "8 Jan 2027", whatever the browser's language: 1/8 is January to some and August to others.
  date: (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
  classes: { primary: "primary", other: "", link: "button", main: "primary wide", below: "wide below", plain: "wide", row: "", danger: "danger", signIn: "primary wide", last: "danger-zone", error: "error" },
  Section: (props) => (
    <>
      <h2>{props.title}</h2>
      <p class="lead">{props.text}</p>
      {props.children}
    </>
  ),
};
