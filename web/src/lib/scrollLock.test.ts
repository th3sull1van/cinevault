import { describe, expect, test } from "bun:test";
import { createBodyScrollLocker } from "./scrollLock";

function makeFakeEnv(opts: { scrollY?: number; innerWidth?: number; clientWidth?: number } = {}) {
  const scrollCalls: Array<[number, number]> = [];
  const env = {
    doc: {
      documentElement: {
        clientWidth: opts.clientWidth ?? 1265,
        style: { overflow: "visible" },
      },
      body: {
        style: {
          overflow: "",
          position: "static",
          top: "",
          left: "",
          right: "",
          width: "auto",
          paddingRight: "2px",
        },
      },
    },
    win: {
      scrollY: opts.scrollY ?? 420,
      innerWidth: opts.innerWidth ?? 1280,
      scrollTo: (x: number, y: number) => {
        scrollCalls.push([x, y]);
      },
    },
  };
  return { env, scrollCalls };
}

describe("body scroll lock (ref-counted)", () => {
  test("locks document scroll with fixed offset and scrollbar compensation, then restores exactly", () => {
    const { env, scrollCalls } = makeFakeEnv({ scrollY: 420, innerWidth: 1280, clientWidth: 1265 });
    const acquire = createBodyScrollLocker(env);

    const release = acquire();
    expect(env.doc.documentElement.style.overflow).toBe("hidden");
    expect(env.doc.body.style.overflow).toBe("hidden");
    expect(env.doc.body.style.position).toBe("fixed");
    expect(env.doc.body.style.top).toBe("-420px");
    expect(env.doc.body.style.left).toBe("0");
    expect(env.doc.body.style.right).toBe("0");
    expect(env.doc.body.style.width).toBe("100%");
    expect(env.doc.body.style.paddingRight).toBe("15px");

    release();
    expect(env.doc.documentElement.style.overflow).toBe("visible");
    expect(env.doc.body.style.overflow).toBe("");
    expect(env.doc.body.style.position).toBe("static");
    expect(env.doc.body.style.top).toBe("");
    expect(env.doc.body.style.width).toBe("auto");
    expect(env.doc.body.style.paddingRight).toBe("2px");
    expect(scrollCalls).toEqual([[0, 420]]);
  });

  test("keeps scroll locked across nested modals and treats duplicate release as a no-op", () => {
    const { env, scrollCalls } = makeFakeEnv({ scrollY: 200, innerWidth: 390, clientWidth: 390 });
    const acquire = createBodyScrollLocker(env);

    const releaseOuter = acquire();
    const releaseInner = acquire();
    expect(env.doc.body.style.paddingRight).toBe("2px");

    releaseInner();
    releaseInner(); // duplicate call must not decrement again
    expect(env.doc.body.style.position).toBe("fixed");
    expect(scrollCalls.length).toBe(0);

    releaseOuter();
    expect(env.doc.body.style.position).toBe("static");
    expect(scrollCalls).toEqual([[0, 200]]);
  });
});
