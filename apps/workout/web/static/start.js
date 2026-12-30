// Shows the home screen as it was last left, until the app has loaded and draws
// the real one. It's a file of its own because the page may not have scripts in
// it. src/start.ts writes what this reads.
try {
  const screen = JSON.parse(localStorage.getItem("workout.home"));
  const user = JSON.parse(localStorage.getItem("workout.user"));
  const home = location.pathname === "/" && !location.hash && !matchMedia("(min-width: 1000px)").matches;
  if (home && screen && screen.owner === (user ? user.id : "local")) {
    const app = document.getElementById("app");
    app.inert = true; // its buttons do nothing yet
    app.innerHTML = screen.html;
  }
} catch {
  // Nothing saved, or storage is blocked: the app draws the first screen.
}
