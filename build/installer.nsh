!macro customInstall
  ; Quote the executable as well as the notebook file for paths containing spaces.
  WriteRegStr SHELL_CONTEXT "Software\Classes\PageMesh.Notebook\shell\open\command" "" '$\"$appExe$\" $\"%1$\"'
!macroend
