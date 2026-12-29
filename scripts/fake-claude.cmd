@ECHO off
REM In the format of the shims of npm (shimTarget, in src/main/ai/process.ts).
"%~dp0\fake-claude.mjs" %*
