# Roblox Avatar Picker

**[Pobierz na Windows / Download for Windows](https://github.com/MarcelBaka/roblox-avatar-picker/releases/latest/download/RobloxAvatarPicker.exe)**

[Polski](#polski) · [English](#english)

![Roblox Avatar Picker](docs/screenshot.png)

## Polski

Przeglądasz avatary członków grupy Roblox jeden po drugim i wybierasz, którzy trafią do Twojej gry. Wynik eksportujesz jako ModuleScript `Characters.luau`.

### Jak zacząć

1. Pobierz `RobloxAvatarPicker.exe` i uruchom. Nic nie trzeba instalować. Działa na Windows 10 i 11.
2. Wpisz ID grupy i zaznacz rangi do przejrzenia. Domyślne rangi są odznaczone, żeby pominąć puste konta.
3. Oceniaj postacie przyciskami albo klawiaturą. Język zmienisz przełącznikiem PL/EN u góry po lewej.
4. Kliknij „Eksportuj do Luau”.

Plik nie jest podpisany cyfrowo, więc Windows może pokazać ostrzeżenie SmartScreen. Jeśli wolisz, uruchom program z kodu źródłowego (niżej).

| Klawisz | Działanie |
| --- | --- |
| → | Dodaj do gry |
| ← | Odrzuć |
| Z | Cofnij |

### Podgląd 3D

Od marca 2026 Roblox udostępnia modele 3D tylko z kluczem Open Cloud. Bez klucza aplikacja pokazuje rendery 2D. Klucz jest darmowy:

1. Otwórz [Creator Dashboard, API Keys](https://create.roblox.com/dashboard/credentials) i kliknij **Create API Key**.
2. W **Access Permissions** dodaj **thumbnails** z operacją **read**.
3. Wklej klucz w aplikacji („Klucz do podglądu 3D”).

Klucz i lista postaci są zapisywane tylko na Twoim komputerze, w `%LOCALAPPDATA%\RobloxAvatarPicker`.

## English

Browse the avatars of a Roblox group's members one by one and pick who goes into your game. Export the result as a `Characters.luau` ModuleScript.

### Getting started

1. Download `RobloxAvatarPicker.exe` and run it. There is nothing to install. It works on Windows 10 and 11.
2. Enter a group ID and tick the ranks to browse. Default ranks are unticked to skip empty accounts.
3. Judge characters with the buttons or the keyboard.
4. Click "Export to Luau".

The language follows your system. Switch it with PL/EN at the top of the left panel.

The file is not code-signed, so Windows may show a SmartScreen warning. If you prefer, run the app from source (below).

| Key | Action |
| --- | --- |
| → | Add to game |
| ← | Reject |
| Z | Undo |

### 3D preview

Since March 2026 Roblox only serves 3D models to requests with an Open Cloud key. Without a key the app shows 2D renders. The key is free:

1. Open [Creator Dashboard, API Keys](https://create.roblox.com/dashboard/credentials) and click **Create API Key**.
2. Under **Access Permissions** add **thumbnails** with the **read** operation.
3. Paste the key in the app ("3D preview key").

The key and your character list are stored only on your computer, in `%LOCALAPPDATA%\RobloxAvatarPicker`.

## Characters.luau

```lua
local Characters: { Character } = {
	{
		UserId = 156,
		Name = "builderman",
		Rarity = "Common",
		Cost = 100,
		Income = 5,
	},
}

return Characters
```

## Kod źródłowy / Running from source

Python 3.10+.

```
pip install -r requirements.txt
python app.py
```

Budowanie .exe / Building the .exe:

```
pip install -r requirements.txt pywebview pyinstaller
pyinstaller --onefile --windowed --name RobloxAvatarPicker --icon icon.ico --add-data "static;static" desktop.py
```

---

Projekt nieoficjalny, niezwiązany z Roblox Corporation. / Unofficial project, not affiliated with Roblox Corporation.
