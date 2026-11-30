import { afterEach, describe, expect, it, vi } from "vitest";
import { copyToClipboard } from "../clipboard";

describe("copyToClipboard", () => {
  const originalWindow = globalThis.window;
  const originalNavigator = globalThis.navigator;
  const originalDocument = globalThis.document;

  afterEach(() => {
    globalThis.window = originalWindow;
    globalThis.navigator = originalNavigator;
    globalThis.document = originalDocument;
    vi.restoreAllMocks();
  });

  it("returns ok=false when input is empty or whitespace", async () => {
    expect(await copyToClipboard("")).toEqual({ ok: false, method: "none" });
    expect(await copyToClipboard("   ")).toEqual({ ok: false, method: "none" });
  });

  it("uses modern Clipboard API when in secure context", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    globalThis.window = { isSecureContext: true };
    globalThis.navigator = { clipboard: { writeText } };

    const res = await copyToClipboard("9012345678");
    expect(res).toEqual({ ok: true, method: "clipboard-api" });
    expect(writeText).toHaveBeenCalledWith("9012345678");
  });

  it("falls back to execCommand copy when Clipboard API throws on mobile", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    const fakeTextarea = {
      value: "",
      style: {},
      parentNode: { removeChild: vi.fn() },
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
    };
    const appendChild = vi.fn();
    const execCommand = vi.fn().mockReturnValue(true);

    globalThis.window = { isSecureContext: true, getSelection: () => null };
    globalThis.navigator = { clipboard: { writeText } };
    globalThis.document = {
      activeElement: null,
      body: { appendChild },
      createElement: vi.fn().mockReturnValue(fakeTextarea),
      execCommand,
    };

    const res = await copyToClipboard("9012345678");
    expect(res).toEqual({ ok: true, method: "exec-command" });
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(fakeTextarea.style.fontSize).toBe("16px");
    expect(fakeTextarea.setSelectionRange).toHaveBeenCalledWith(0, 10);
    expect(fakeTextarea.parentNode.removeChild).toHaveBeenCalledWith(fakeTextarea);
  });
});
