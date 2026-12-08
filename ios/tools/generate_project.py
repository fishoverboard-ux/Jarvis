#!/usr/bin/env python3
"""Regenerates Jarvis.xcodeproj from the files in Jarvis/.

Run from the repo root:  python3 tools/generate_project.py
"""
import hashlib, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = "Jarvis"
BUNDLE_ID = "com.clientsaplenty.jarvis"
DEPLOYMENT = "17.0"

def uid(*parts):
    return hashlib.md5("/".join(parts).encode()).hexdigest()[:24].upper()

def q(v):
    s = str(v)
    if s and all(c.isalnum() or c in "._/" for c in s) and not s.startswith("_"):
        return s
    return '"' + s.replace('\\', '\\\\').replace('"', '\\"') + '"'

src_root = os.path.join(ROOT, APP)
swift_files, resources = [], []
groups = {}  # rel dir -> list of child (kind, relpath)
for dirpath, dirnames, filenames in os.walk(src_root):
    rel = os.path.relpath(dirpath, src_root)
    rel = "" if rel == "." else rel
    if rel.endswith(".xcassets") or ".xcassets" + os.sep in rel + os.sep and rel.count(".xcassets") and not rel.endswith(".xcassets"):
        dirnames[:] = []
        continue
    dirnames.sort(); filenames.sort()
    children = groups.setdefault(rel, [])
    for d in list(dirnames):
        p = os.path.join(rel, d) if rel else d
        if d.endswith(".xcassets"):
            children.append(("file", p)); resources.append(p)
            dirnames.remove(d)
        else:
            children.append(("group", p))
    for f in filenames:
        if f.startswith("."):
            continue
        p = os.path.join(rel, f) if rel else f
        if f.endswith(".swift"):
            children.append(("file", p)); swift_files.append(p)

def file_type(p):
    if p.endswith(".swift"): return "sourcecode.swift"
    if p.endswith(".xcassets"): return "folder.assetcatalog"
    return "text"

objs = {}
def add(section, oid, body):
    objs.setdefault(section, []).append((oid, body))

product_ref = uid("product")
main_group = uid("group", "main")
products_group = uid("group", "products")
target = uid("target")
project = uid("project")
src_phase, fw_phase, res_phase = uid("phase", "sources"), uid("phase", "frameworks"), uid("phase", "resources")
proj_cfg_list, tgt_cfg_list = uid("cfglist", "project"), uid("cfglist", "target")
cfg = {(k, n): uid("cfg", k, n) for k in ("project", "target") for n in ("Debug", "Release")}

for p in swift_files + resources:
    add("PBXFileReference", uid("ref", p),
        f'{{isa = PBXFileReference; lastKnownFileType = {file_type(p)}; path = {q(os.path.basename(p))}; sourceTree = "<group>"; }}')
    add("PBXBuildFile", uid("build", p),
        f'{{isa = PBXBuildFile; fileRef = {uid("ref", p)} /* {os.path.basename(p)} */; }}')
add("PBXFileReference", product_ref,
    f'{{isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = {APP}.app; sourceTree = BUILT_PRODUCTS_DIR; }}')

def child_id(kind, p):
    return uid("group", p) if kind == "group" else uid("ref", p)

for rel, children in groups.items():
    ids = ",\n\t\t\t\t".join(child_id(k, p) for k, p in children)
    gid = uid("group", rel) if rel else uid("group", APP)
    name = os.path.basename(rel) if rel else APP
    add("PBXGroup", gid, f'{{isa = PBXGroup; children = (\n\t\t\t\t{ids},\n\t\t\t); path = {q(name)}; sourceTree = "<group>"; }}')
add("PBXGroup", main_group, f'{{isa = PBXGroup; children = (\n\t\t\t\t{uid("group", APP)},\n\t\t\t\t{products_group},\n\t\t\t); sourceTree = "<group>"; }}')
add("PBXGroup", products_group, f'{{isa = PBXGroup; children = (\n\t\t\t\t{product_ref},\n\t\t\t); name = Products; sourceTree = "<group>"; }}')

src_ids = ",\n\t\t\t\t".join(uid("build", p) for p in swift_files)
res_ids = ",\n\t\t\t\t".join(uid("build", p) for p in resources)
add("PBXSourcesBuildPhase", src_phase, f'{{isa = PBXSourcesBuildPhase; buildActionMask = 2147483647; files = (\n\t\t\t\t{src_ids},\n\t\t\t); runOnlyForDeploymentPostprocessing = 0; }}')
add("PBXFrameworksBuildPhase", fw_phase, '{isa = PBXFrameworksBuildPhase; buildActionMask = 2147483647; files = (\n\t\t\t); runOnlyForDeploymentPostprocessing = 0; }')
add("PBXResourcesBuildPhase", res_phase, f'{{isa = PBXResourcesBuildPhase; buildActionMask = 2147483647; files = (\n\t\t\t\t{res_ids},\n\t\t\t); runOnlyForDeploymentPostprocessing = 0; }}')

add("PBXNativeTarget", target, f'''{{
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = {tgt_cfg_list};
\t\t\tbuildPhases = (
\t\t\t\t{src_phase},
\t\t\t\t{fw_phase},
\t\t\t\t{res_phase},
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t);
\t\t\tname = {APP};
\t\t\tproductName = {APP};
\t\t\tproductReference = {product_ref};
\t\t\tproductType = "com.apple.product-type.application";
\t\t}}''')

add("PBXProject", project, f'''{{
\t\t\tisa = PBXProject;
\t\t\tattributes = {{
\t\t\t\tBuildIndependentTargetsInParallel = 1;
\t\t\t\tLastSwiftUpdateCheck = 1500;
\t\t\t\tLastUpgradeCheck = 1500;
\t\t\t\tTargetAttributes = {{
\t\t\t\t\t{target} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;
\t\t\t\t\t}};
\t\t\t\t}};
\t\t\t}};
\t\t\tbuildConfigurationList = {proj_cfg_list};
\t\t\tcompatibilityVersion = "Xcode 14.0";
\t\t\tdevelopmentRegion = en;
\t\t\thasScannedForEncodings = 0;
\t\t\tknownRegions = (
\t\t\t\ten,
\t\t\t\tBase,
\t\t\t);
\t\t\tmainGroup = {main_group};
\t\t\tproductRefGroup = {products_group};
\t\t\tprojectDirPath = "";
\t\t\tprojectRoot = "";
\t\t\ttargets = (
\t\t\t\t{target},
\t\t\t);
\t\t}}''')

common_project = {
    "ALWAYS_SEARCH_USER_PATHS": "NO",
    "ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS": "YES",
    "CLANG_ANALYZER_NONNULL": "YES",
    "CLANG_CXX_LANGUAGE_STANDARD": "gnu++20",
    "CLANG_ENABLE_MODULES": "YES",
    "CLANG_ENABLE_OBJC_ARC": "YES",
    "CLANG_ENABLE_OBJC_WEAK": "YES",
    "COPY_PHASE_STRIP": "NO",
    "ENABLE_STRICT_OBJC_MSGSEND": "YES",
    "ENABLE_USER_SCRIPT_SANDBOXING": "YES",
    "GCC_C_LANGUAGE_STANDARD": "gnu17",
    "GCC_NO_COMMON_BLOCKS": "YES",
    "IPHONEOS_DEPLOYMENT_TARGET": DEPLOYMENT,
    "LOCALIZATION_PREFERS_STRING_CATALOGS": "YES",
    "MTL_FAST_MATH": "YES",
    "SDKROOT": "iphoneos",
}
debug_project = dict(common_project, **{
    "DEBUG_INFORMATION_FORMAT": "dwarf",
    "ENABLE_TESTABILITY": "YES",
    "GCC_DYNAMIC_NO_PIC": "NO",
    "GCC_OPTIMIZATION_LEVEL": "0",
    "GCC_PREPROCESSOR_DEFINITIONS": '("DEBUG=1", "$(inherited)")',
    "MTL_ENABLE_DEBUG_INFO": "INCLUDE_SOURCE",
    "ONLY_ACTIVE_ARCH": "YES",
    "SWIFT_ACTIVE_COMPILATION_CONDITIONS": '"DEBUG $(inherited)"',
    "SWIFT_OPTIMIZATION_LEVEL": '"-Onone"',
})
release_project = dict(common_project, **{
    "DEBUG_INFORMATION_FORMAT": '"dwarf-with-dsym"',
    "ENABLE_NS_ASSERTIONS": "NO",
    "MTL_ENABLE_DEBUG_INFO": "NO",
    "SWIFT_COMPILATION_MODE": "wholemodule",
    "VALIDATE_PRODUCT": "YES",
})
target_settings = {
    "ASSETCATALOG_COMPILER_APPICON_NAME": "AppIcon",
    "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME": "AccentColor",
    "CODE_SIGN_STYLE": "Automatic",
    "CURRENT_PROJECT_VERSION": "1",
    "DEVELOPMENT_TEAM": '""',
    "ENABLE_PREVIEWS": "YES",
    "GENERATE_INFOPLIST_FILE": "YES",
    "INFOPLIST_KEY_CFBundleDisplayName": "Jarvis",
    "INFOPLIST_KEY_LSApplicationCategoryType": '"public.app-category.lifestyle"',
    "INFOPLIST_KEY_UIApplicationSceneManifest_Generation": "YES",
    "INFOPLIST_KEY_UIApplicationSupportsIndirectInputEvents": "YES",
    "INFOPLIST_KEY_UILaunchScreen_Generation": "YES",
    "INFOPLIST_KEY_NSSpeechRecognitionUsageDescription": "Jarvis listens to recipe videos so it can write the recipe down for you.",
    "INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone": "UIInterfaceOrientationPortrait",
    "LD_RUNPATH_SEARCH_PATHS": '("$(inherited)", "@executable_path/Frameworks")',
    "MARKETING_VERSION": "1.0",
    "PRODUCT_BUNDLE_IDENTIFIER": BUNDLE_ID,
    "PRODUCT_NAME": '"$(TARGET_NAME)"',
    "SUPPORTED_PLATFORMS": '"iphoneos iphonesimulator"',
    "SUPPORTS_MACCATALYST": "NO",
    "SWIFT_EMIT_LOC_STRINGS": "YES",
    "SWIFT_VERSION": "5.0",
    "TARGETED_DEVICE_FAMILY": "1",
}

def settings_block(d):
    def val(v):
        return v if v.startswith(('"', '(')) else q(v)
    return "\n".join(f"\t\t\t\t{k} = {val(v)};" for k, v in sorted(d.items()))

for (kind, name), oid in cfg.items():
    d = (debug_project if name == "Debug" else release_project) if kind == "project" else target_settings
    add("XCBuildConfiguration", oid, f'{{\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {{\n{settings_block(d)}\n\t\t\t}};\n\t\t\tname = {name};\n\t\t}}')
for kind, lid in (("project", proj_cfg_list), ("target", tgt_cfg_list)):
    add("XCConfigurationList", lid, f'{{\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t{cfg[(kind, "Debug")]},\n\t\t\t\t{cfg[(kind, "Release")]},\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t}}')

out = ["// !$*UTF8*$!", "{", "\tarchiveVersion = 1;", "\tclasses = {", "\t};", "\tobjectVersion = 56;", "\tobjects = {", ""]
for section in sorted(objs):
    out.append(f"/* Begin {section} section */")
    for oid, body in sorted(objs[section]):
        out.append(f"\t\t{oid} = {body};")
    out.append(f"/* End {section} section */")
    out.append("")
out += ["\t};", f"\trootObject = {project};", "}", ""]

proj_dir = os.path.join(ROOT, f"{APP}.xcodeproj")
os.makedirs(os.path.join(proj_dir, "project.xcworkspace"), exist_ok=True)
with open(os.path.join(proj_dir, "project.pbxproj"), "w") as fh:
    fh.write("\n".join(out))
with open(os.path.join(proj_dir, "project.xcworkspace", "contents.xcworkspacedata"), "w") as fh:
    fh.write('<?xml version="1.0" encoding="UTF-8"?>\n<Workspace\n   version = "1.0">\n   <FileRef\n      location = "self:">\n   </FileRef>\n</Workspace>\n')

scheme_dir = os.path.join(proj_dir, "xcshareddata", "xcschemes")
os.makedirs(scheme_dir, exist_ok=True)
ref = f'''<BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{target}"
               BuildableName = "{APP}.app"
               BlueprintName = "{APP}"
               ReferencedContainer = "container:{APP}.xcodeproj">
            </BuildableReference>'''
with open(os.path.join(scheme_dir, f"{APP}.xcscheme"), "w") as fh:
    fh.write(f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme
   LastUpgradeVersion = "1500"
   version = "1.7">
   <BuildAction
      parallelizeBuildables = "YES"
      buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "YES"
            buildForProfiling = "YES"
            buildForArchiving = "YES"
            buildForAnalyzing = "YES">
            {ref}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      shouldUseLaunchSchemeArgsEnv = "YES">
   </TestAction>
   <LaunchAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      launchStyle = "0"
      useCustomWorkingDirectory = "NO"
      ignoresPersistentStateOnLaunch = "NO"
      debugDocumentVersioning = "YES"
      debugServiceExtension = "internal"
      allowLocationSimulation = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         {ref}
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction
      buildConfiguration = "Release"
      shouldUseLaunchSchemeArgsEnv = "YES"
      savedToolIdentifier = ""
      useCustomWorkingDirectory = "NO"
      debugDocumentVersioning = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         {ref}
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction
      buildConfiguration = "Debug">
   </AnalyzeAction>
   <ArchiveAction
      buildConfiguration = "Release"
      revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
''')
print(f"Wrote {APP}.xcodeproj with {len(swift_files)} Swift files and {len(resources)} resource(s).")
