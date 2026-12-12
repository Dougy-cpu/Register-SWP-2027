import { afterEach, describe, expect, it } from "vitest";
import snippet from "../../../../../website/swp-book-team.html?raw";

function runEmbed() {
  const template = document.createElement("template");
  template.innerHTML = snippet;
  const source = template.content.querySelector("script")!.textContent!;
  new Function(source)();
}
function page(path = "/book") {
  window.history.replaceState(null, "", path);
  document.body.innerHTML = [
    '<a href="https://register.swpsummit.com/?pass=hr"><span>Book Workforce Pass</span></a>',
    '<a href="https://register.swpsummit.com/?pass=business">Book Business Pass</a>',
    '<a href="https://register.swpsummit.com/?pass=hr">Workforce Pass</a>',
    "<table><tr><th>Passes</th><th>Saving</th><th>Per person</th></tr><tr><td>1–2</td><td>0%</td><td>£189.00</td></tr><tr><td>3–4</td><td>15%</td><td>£160.65</td></tr></table>",
    "<table><tr><th>Passes</th><th>Saving</th><th>Per person</th></tr><tr><td>1</td><td>0%</td><td>£399.00</td></tr><tr><td>2–4</td><td>10%</td><td>£359.10</td></tr></table>",
  ].join("");
}
afterEach(() => {
  document.body.replaceChildren();
  window.history.replaceState(null, "", "/");
});
describe("Summit website pass links", () => {
  it("reads the two existing price tables and enhances each card just once", () => {
    page();
    runEmbed();
    runEmbed();
    const routes = document.querySelectorAll(".swp-team-route");
    expect(routes).toHaveLength(2);
    expect(routes[0].textContent).toContain("3 people at £160.65 each + VAT (15% off)");
    expect(routes[1].textContent).toContain("2 people at £359.10 each + VAT (10% off)");
    expect(routes[0].querySelector("a")?.search).toBe("?pass=hr&quantity=3");
    expect(routes[1].querySelector("a")?.search).toBe("?pass=business&quantity=2");
    expect(document.querySelectorAll("a")).toHaveLength(5);
  });
  it("leaves links elsewhere alone and avoids stale rates if a table is missing", () => {
    page("/agenda");
    runEmbed();
    expect(document.querySelector(".swp-team-route")).toBeNull();
    page();
    document.querySelector("table")?.remove();
    runEmbed();
    expect(document.querySelector(".swp-team-route")?.textContent).toContain(
      "See the current rate for 3 people",
    );
  });
});
