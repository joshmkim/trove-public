import { existsSync } from "fs";
import path from "path";

/** Prefer the project venv so API routes don't depend on global pip packages. */
export function getPythonExecutable(): string {
  const venvPython = path.join(process.cwd(), ".venv", "bin", "python3");
  if (existsSync(venvPython)) return venvPython;
  return "python3";
}
