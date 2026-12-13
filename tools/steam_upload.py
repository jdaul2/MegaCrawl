"""
Uploads what tools/build_steam.py made to Steam, with steamcmd: one depot per system, to a branch that isn't live.

Usage:  python tools/steam_upload.py <app id> <steam login> [branch] [--desc "what changed"]
        branch: the Steamworks branch to put the build on (default "beta"); "" uploads without setting any branch.
        Uploads whatever dist-steam/ holds: win-unpacked/ to depot <app id + 1>, linux-unpacked/ to <app id + 2>.

steamcmd asks for the password and the Steam Guard code itself. The default branch can't be set from here:
make a build live for everybody on the Steamworks site (steam/README.md).
"""
import os
import shutil
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
BUILT = os.path.join(ROOT, "dist-steam")
OUT = os.path.join(ROOT, "steam", "output")
DEPOTS = {"win-unpacked": 1, "linux-unpacked": 2}


def vdf(obj, depth=0):
    """Valve's KeyValues text: "key" "value", or "key" { ... }."""
    pad = "\t" * depth
    lines = []
    for k, v in obj.items():
        if isinstance(v, dict):
            lines += [f'{pad}"{k}"', f"{pad}{{", vdf(v, depth + 1), f"{pad}}}"]
        else:
            lines.append(f'{pad}"{k}"\t"{v}"')
    return "\n".join(lines)


def main():
    args, desc = sys.argv[1:], ""
    if "--desc" in args:
        i = args.index("--desc")
        desc = args[i + 1] if i + 1 < len(args) else ""
        del args[i:i + 2]
    if len(args) < 2 or not args[0].isdigit():
        sys.exit(__doc__)
    app, login = int(args[0]), args[1]
    branch = args[2] if len(args) > 2 else "beta"
    if branch == "default":
        sys.exit("The default branch is set live on the Steamworks site, after the build has been tried on a beta branch.")

    depots = {}
    for folder, n in DEPOTS.items():
        if os.path.isdir(os.path.join(BUILT, folder)):
            depots[str(app + n)] = {"FileMapping": {"LocalPath": f"{folder}/*", "DepotPath": ".", "recursive": "1"}}
    if not depots:
        sys.exit("dist-steam/ is empty: run tools/build_steam.py first.")

    os.makedirs(OUT, exist_ok=True)
    script = os.path.join(OUT, "app_build.vdf")
    with open(script, "w", encoding="utf8") as f:
        f.write(vdf({"AppBuild": {
            "AppID": str(app),
            "Desc": desc.replace('"', "'") or version(),
            "ContentRoot": BUILT.replace("\\", "/") + "/",
            "BuildOutput": OUT.replace("\\", "/") + "/",
            "SetLive": branch,
            "Depots": depots,
        }}) + "\n")
    print(f"{script}: depots {', '.join(depots)}, branch {branch or '(none)'}")

    steamcmd = shutil.which("steamcmd") or shutil.which("steamcmd.exe")
    if not steamcmd:
        sys.exit(f"steamcmd isn't on the PATH (https://developer.valvesoftware.com/wiki/SteamCMD). With it:\n  steamcmd +login {login} +run_app_build \"{script}\" +quit")
    subprocess.run([steamcmd, "+login", login, "+run_app_build", script, "+quit"], check=True)


def version():
    """What the build is called on the Steamworks site: the version the main menu shows, and the commit."""
    try:
        run = lambda c: subprocess.run(c, shell=True, check=True, cwd=ROOT, capture_output=True, text=True).stdout.strip()
        return f"MegaCrawl build {run('git rev-list --count HEAD')} ({run('git rev-parse --short HEAD')})"
    except Exception:
        return "MegaCrawl"


if __name__ == "__main__":
    main()
