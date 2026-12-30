@echo off
rem The same as build.sh, for Windows without Git Bash.
setlocal
cd /d "%~dp0"
if not exist dist mkdir dist
set "CHANGES=HEAD"
rem Without changes the answer is empty, and the last commit is packed.
git stash create >dist\changes || exit /b 1
set /p CHANGES=<dist\changes
del dist\changes
git archive --prefix=yt-light/ -o dist/yt-light.zip %CHANGES% LICENSE ":(glob)*.js" ":(glob)*.css" ":(glob)*.html" icons _locales manifest.json setup || exit /b 1
node firefox.mjs || exit /b 1
git archive --add-file=dist/manifest.json -o dist/yt-light-firefox.zip %CHANGES% LICENSE ":(glob)*.js" ":(glob)*.css" ":(glob)*.html" icons _locales || exit /b 1
del dist\manifest.json
echo Made dist\yt-light.zip and dist\yt-light-firefox.zip
