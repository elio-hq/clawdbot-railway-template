// Add a method group: create ./<name>.js exporting { namespace, tools: [{ name, description, inputSchema?, run(args, ctx) }] }, then list it here.
import career from "./career.js";

export const methods = [career];
