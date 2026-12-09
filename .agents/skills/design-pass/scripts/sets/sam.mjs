// Sam, the in-app chat: the beta gate, then the chat after opting in.
export default [
  { name: "sam-gate", path: "/p/{project}/sam" },
  {
    name: "sam-chat",
    path: "/p/{project}/sam",
    run: async (page) => {
      await page.evaluate(() => localStorage.setItem("sam-beta-opt-in", "1"));
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForTimeout(2500);
    },
  },
];
