import { localHost } from "./host.ts";
import { serve } from "./mcp.ts";
import { tools } from "./tools.ts";

await serve(tools(localHost(process.env["CLAUDE_PROJECT_DIR"] ?? process.cwd())), process.stdin, process.stdout);
