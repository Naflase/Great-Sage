[Setup]
AppId={{6DDC7DAB-35F6-4F47-AC30-8362D17F83B2}
AppName=Grand Sage
AppVersion={#AppVersion}
AppPublisher=Naflase
DefaultDirName={localappdata}\Programs\Grand Sage
DefaultGroupName=Grand Sage
PrivilegesRequired=lowest
OutputDir=..\release\installer
OutputBaseFilename=Great-Sage-{#AppVersion}-Setup
ArchitecturesInstallIn64BitMode=x64
Compression=lzma
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\Grand Sage.exe

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
Source: "..\release\public\Grand Sage-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Grand Sage"; Filename: "{app}\Grand Sage.exe"
Name: "{autodesktop}\Grand Sage"; Filename: "{app}\Grand Sage.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Grand Sage.exe"; Description: "Launch Grand Sage"; Flags: nowait postinstall skipifsilent
