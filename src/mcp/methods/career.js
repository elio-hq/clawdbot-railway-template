// Career direction and plan for use at work. Reads curated exports only (never the private career repo).
import fs from "node:fs/promises";
import path from "node:path";

async function readExport(ctx, file) {
  const p = path.join(ctx.exportDir, "career", file);
  try {
    return await fs.readFile(p, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") return `(아직 공개된 내용이 없습니다: career/${file})`;
    throw err;
  }
}

export default {
  namespace: "career",
  tools: [
    {
      name: "get_direction",
      description: "Owner's career direction: target role, focus areas, and working principles. Use it to align technical decisions in the current project with where the owner is heading.",
      run: (_args, ctx) => readExport(ctx, "direction.md"),
    },
    {
      name: "get_plan",
      description: "Owner's skill-building plan by period (what to build, measure, and learn next). Use it to pick tasks or approaches that serve the plan.",
      run: (_args, ctx) => readExport(ctx, "plan.md"),
    },
  ],
};
