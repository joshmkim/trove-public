import { NextResponse } from "next/server";
import { execFile } from "child_process";
import path from "path";
import { getPythonExecutable } from "@/lib/python";

export async function POST() {
  const scriptPath = path.join(process.cwd(), "scripts", "train_forecast.py");

  return new Promise<NextResponse>((resolve) => {
    execFile(
      getPythonExecutable(),
      [scriptPath],
      { cwd: process.cwd(), env: process.env, timeout: 5 * 60 * 1000 /* 5 min */ },
      (error, stdout, stderr) => {
        if (error) {
          console.error("[forecasts] script error:", stderr || error.message);
          resolve(
            NextResponse.json(
              { status: "error", message: stderr || error.message },
              { status: 500 }
            )
          );
          return;
        }
        console.log("[forecasts] script output:", stdout);
        resolve(NextResponse.json({ status: "complete", output: stdout }));
      }
    );
  });
}
