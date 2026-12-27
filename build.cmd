@echo off
rem The same as build.sh, for Windows without Git Bash.
setlocal
cd /d "%~dp0"
if not exist dist mkdir dist
set "CHANGES=HEAD"
for /f %%i in ('git stash create') do set "CHANGES=%%i"
git archive --prefix=yt-light/ -o dist/yt-light.zip %CHANGES% LICENSE manifest.json ":(glob)*.js" ":(glob)*.css" ":(glob)*.html" icons setup || exit /b 1
echo Made dist\yt-light.zip
