import { afterEach, describe, expect, it } from "vitest";
import { checkAccess } from "@/lib/server/auth";

const basic = (user: string, pass: string) => ({ authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` });
const req = (headers: Record<string, string> = {}) => new Request("http://x/api/projects", { headers });

describe("APP_PASSWORD access check", () => {
  afterEach(() => {
    delete process.env.APP_PASSWORD;
  });

  it("is open when no password is configured", () => {
    expect(checkAccess(req())).toBeNull();
  });

  it("asks for the password with a Basic challenge", () => {
    process.env.APP_PASSWORD = "s3cret:with:colons";
    const res = checkAccess(req())!;
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Basic realm=/);
  });

  it("accepts the right password with any user name, rejects wrong ones", () => {
    process.env.APP_PASSWORD = "s3cret:with:colons";
    expect(checkAccess(req(basic("anyone", "s3cret:with:colons")))).toBeNull();
    expect(checkAccess(req(basic("", "s3cret:with:colons")))).toBeNull();
    expect(checkAccess(req(basic("anyone", "s3cret")))?.status).toBe(401);
    expect(checkAccess(req({ authorization: "Bearer s3cret:with:colons" }))?.status).toBe(401);
  });
});
