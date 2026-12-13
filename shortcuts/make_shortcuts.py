"""Builds the iPhone Shortcuts for Jarvis as unsigned .shortcut files (XML plists).

  python3 shortcuts/make_shortcuts.py OWNER [DATA_REPO]

Writes shortcuts/Save to Jarvis.plist, Add to Jarvis.plist, Jarvis remind me.plist, Jarvis done.plist and Get me Jarvis.plist. On a Mac, convert and sign each one
(shortcuts sign won't take the XML version):
  plutil -convert binary1 -o "Save to Jarvis.wflow" "Save to Jarvis.plist"
  shortcuts sign --mode anyone --input "Save to Jarvis.wflow" --output "Save to Jarvis.shortcut"
then AirDrop the .shortcut file to the iPhone to add it. See SETUP.md section 3. No secrets are stored here: the GitHub token is asked for when
the Shortcut is added (an import question), so the files are safe to keep in a public repo.

Why ready-made files: building these by hand in the Shortcuts app failed repeatedly (the link step was
not wired, so GitHub got an empty url). These accept any shared content, pull the first link out of it
with a regex (falling back to the clipboard), and say in plain words what went wrong.
"""
import os
import plistlib
import sys
import uuid

OBJ = "￼"  # Shortcuts marks a variable's place in text with this character
ALL_INPUT_TYPES = [
    "WFAppContentItem", "WFAppStoreAppContentItem", "WFArticleContentItem", "WFContactContentItem",
    "WFDateContentItem", "WFEmailAddressContentItem", "WFFolderContentItem", "WFGenericFileContentItem",
    "WFImageContentItem", "WFiTunesProductContentItem", "WFLocationContentItem", "WFDCMapsLinkContentItem",
    "WFAVAssetContentItem", "WFPDFContentItem", "WFPhoneNumberContentItem", "WFRichTextContentItem",
    "WFSafariWebPageContentItem", "WFStringContentItem", "WFURLContentItem",
]
LINK_PATTERN = r"""https?://[^\s"'<>\\]*[^\s"'<>\\.,;:!?)\]]"""


def uid():
    return str(uuid.uuid4()).upper()


def out(action, name):
    """A reference to an action's output."""
    return {"Type": "ActionOutput", "OutputUUID": action["WFWorkflowActionParameters"]["UUID"], "OutputName": name}


SHORTCUT_INPUT = {"Type": "ExtensionInput"}
CLIPBOARD = {"Type": "Clipboard"}


def text(*parts):
    """Text with variables: parts are plain strings or references from out()."""
    s, attachments = "", {}
    for p in parts:
        if isinstance(p, str):
            s += p
        else:
            attachments["{%d, 1}" % utf16_len(s)] = p
            s += OBJ
    return {"Value": {"string": s, "attachmentsByRange": attachments}, "WFSerializationType": "WFTextTokenString"}


def utf16_len(s):
    return len(s.encode("utf-16-le")) // 2


def var(ref):
    return {"Value": ref, "WFSerializationType": "WFTextTokenAttachment"}


def action(ident, **params):
    params.setdefault("UUID", uid())
    return {"WFWorkflowActionIdentifier": "is.workflow.actions." + ident, "WFWorkflowActionParameters": params}


def text_action(*parts):
    return action("gettext", WFTextActionText=text(*parts))


def dict_items(pairs):
    items = []
    for key, value in pairs:
        if isinstance(value, list):  # nested dictionary
            items.append({"WFItemType": 1, "WFKey": text(key), "WFValue": {
                "Value": {"Value": {"WFDictionaryFieldValueItems": dict_items(value)},
                          "WFSerializationType": "WFDictionaryFieldValue"},
                "WFSerializationType": "WFDictionaryFieldValue"}})
        else:
            items.append({"WFItemType": 0, "WFKey": text(key), "WFValue": text(*value) if isinstance(value, tuple) else text(value)})
    return items


def dictionary(pairs):
    return {"Value": {"WFDictionaryFieldValueItems": dict_items(pairs)}, "WFSerializationType": "WFDictionaryFieldValue"}


def post_dispatch(url, token_action, inputs):
    return action(
        "downloadurl",
        WFURL=url,
        Advanced=True,
        WFHTTPMethod="POST",
        ShowHeaders=True,
        WFHTTPHeaders=dictionary([
            ("Authorization", (out(token_action, "Text"),)),
            ("Accept", "application/vnd.github+json"),
            ("X-GitHub-Api-Version", "2022-11-28"),
        ]),
        WFHTTPBodyType="JSON",
        WFJSONValues=dictionary([("ref", "main"), ("inputs", inputs)]),
    )


def if_block(condition, ref, then_actions, else_actions=None, contains=None):
    """condition: 99 = contains `contains`, 100 = has any value, 101 = does not have any value.
    Returns (actions, end_action)."""
    group = uid()
    extra = {"WFConditionalActionString": contains} if contains is not None else {}
    acts = [action("conditional", GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=condition,
                   WFInput={"Type": "Variable", "Variable": var(ref)}, **extra)]
    acts += then_actions
    if else_actions is not None:
        acts.append(action("conditional", GroupingIdentifier=group, WFControlFlowMode=1))
        acts += else_actions
    end = action("conditional", GroupingIdentifier=group, WFControlFlowMode=2)
    acts.append(end)
    return acts, end


def shortcut(actions, token_index, input_types, types, glyph, color):
    return {
        "WFWorkflowClientVersion": "2607.0.5",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": color, "WFWorkflowIconGlyphNumber": glyph},
        "WFWorkflowImportQuestions": [] if token_index is None else [{
            "ActionIndex": token_index,
            "Category": "Parameter",
            "ParameterKey": "WFTextActionText",
            "DefaultValue": "",
            "Text": "Paste your Jarvis key. In Jarvis go to Settings and tap “Authorization value” to copy it. "
                    "It starts with “Bearer”.",
        }],
        "WFWorkflowInputContentItemClasses": input_types,
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowHasShortcutInputVariables": bool(input_types),
        "WFWorkflowTypes": types,
        "WFWorkflowActions": actions,
    }


def error_check(post):
    """GitHub answers a good request with an empty reply (204), or with the run's details in newer
    API versions, and a bad one with {"message": ...}. Read the reply as plain text (Get Dictionary
    Value fails outright on the empty reply) and treat it as an error only if it mentions "message" (run details never do)."""
    return text_action(out(post, "Contents of URL"))


def save_to_jarvis(base):
    token = text_action("Bearer ")
    urls = action("detect.link", WFInput=var(SHORTCUT_INPUT))  # Safari pages give their address here
    shared = text_action(out(urls, "URLs"), "\n", SHORTCUT_INPUT)
    found = action("text.match", WFMatchTextPattern=LINK_PATTERN, text=text(out(shared, "Text")))
    clip = text_action(CLIPBOARD)
    clip_found = action("text.match", WFMatchTextPattern=LINK_PATTERN, text=text(out(clip, "Text")))
    keep = action("getvariable", WFVariable=var(out(found, "Matches")))
    pick_acts, pick_end = if_block(101, out(found, "Matches"), [clip, clip_found], [keep])
    link = action("getitemfromlist", WFItemSpecifier="First Item", WFInput=var(out(pick_end, "If Result")))
    nothing_acts, _ = if_block(101, out(link, "Item from List"), [
        action("alert", WFAlertActionTitle="No link found",
               WFAlertActionMessage=text("Jarvis couldn't find a link in what was shared. It got:\n\n",
                                         out(shared, "Text"),
                                         "\n\nTry Copy link in Instagram, then run Save to Jarvis again."),
               WFAlertActionCancelButtonShown=False),
        action("exit"),
    ])
    post = post_dispatch(f"{base}/actions/workflows/save-recipe.yml/dispatches", token,
                         [("url", (out(link, "Item from List"),))])
    err = error_check(post)
    report, _ = if_block(99, out(err, "Text"), [
        action("alert", WFAlertActionTitle="Jarvis couldn't save it",
               WFAlertActionMessage=text("GitHub said: ", out(err, "Text")),
               WFAlertActionCancelButtonShown=False),
    ], contains='message', else_actions=[
        action("notification", WFNotificationActionTitle="Saving to Jarvis",
               WFNotificationActionBody=text("Reading the recipe from ", out(link, "Item from List"),
                                             ". It'll be in Jarvis in a few minutes.")),
    ])
    actions = [token, urls, shared, found] + pick_acts + [link] + nothing_acts + [post, err] + report
    return shortcut(actions, 0, ALL_INPUT_TYPES, ["ActionExtension"], 59511, 4282601983)


WAITING = "Jarvis waiting.txt"  # in the Shortcuts folder in iCloud Drive (no subfolder to create)


def add_to_jarvis(base):
    """Siri: "Add to Jarvis". Whatever is said is written to a small file first, then everything in
    that file is sent. With no signal the send fails (Shortcuts shows its own "offline" error) but the
    words stay in the file, so they go up with the next add that has signal. The file is emptied only
    after GitHub accepts the request."""
    token = text_action("Bearer ")
    ask = action("ask", WFAskActionPrompt="What would you like to add?", WFInputType="Text")
    said = out(ask, "Provided Input")
    keep = action("file.append", WFFilePath=WAITING, WFInput=text(said, "\n"), WFAppendFileWriteMode="Append")
    waiting = action("documentpicker.open", WFGetFilePath=WAITING, WFFileErrorIfNotFound=False, WFShowFilePicker=False)
    everything = text_action(out(waiting, "File"))
    post = post_dispatch(f"{base}/actions/workflows/add-items.yml/dispatches", token, [("items", (out(everything, "Text"),))])
    err = error_check(post)
    report, _ = if_block(99, out(err, "Text"), [
        action("showresult", Text=text("Jarvis will try again next time. GitHub said: ", out(err, "Text"))),
    ], contains='message', else_actions=[
        # Empty the waiting file (a single space: the shopping list ignores blanks).
        action("documentpicker.save", WFInput=text(" "), WFFileDestinationPath=WAITING,
               WFSaveFileOverwrite=True, WFAskWhereToSave=False),
        action("showresult", Text=text("Added to your list: ", out(everything, "Text"))),
    ])
    return shortcut([token, ask, keep, waiting, everything, post, err] + report, 0, [], [], 59446, 4251333119)


# ---------------------------------------------------------------- reminders

REMINDER_LIST = "Jarvis"  # a list in Apple's Reminders app (make it once, by hand)
DONE_NOTE = "When it’s done, say “Hey Siri, Jarvis done”."


def dated(ref, pattern):
    """A reference shown as a date in the given pattern (e.g. yyyy-MM-dd)."""
    return dict(ref, Aggrandizements=[{"Type": "WFDateFormatVariableAggrandizement", "WFDateFormat": pattern,
                                       "WFDateFormatStyle": "Custom", "WFISO8601IncludeTime": False}])


def prop(ref, name):
    return dict(ref, Aggrandizements=[{"Type": "WFPropertyVariableAggrandizement", "PropertyName": name}])


REPEAT_ITEM = {"Type": "Variable", "VariableName": "Repeat Item"}


def at_time(day_ref, hhmm):
    """A Date action for that day at a time: "2027-01-06 09:00"."""
    return action("date", WFDateActionMode="Specified Date", WFDateActionDate=text(dated(day_ref, "yyyy-MM-dd"), " " + hhmm))


def shift_days(day_ref, n):
    return action("adjustdate", WFDate=text(day_ref), WFInput=text(day_ref),
                  WFDuration={"Value": {"Magnitude": str(abs(n)), "Unit": "days"}, "WFSerializationType": "WFQuantityFieldValue"},
                  WFAdjustOperation="Add" if n > 0 else "Subtract")


def reminder_filter(templates, input_ref=None):
    params = {"WFContentItemFilter": {"Value": {"WFActionParameterFilterPrefix": 1, "WFContentPredicateBoundedDate": False,
                                                "WFActionParameterFilterTemplates": templates},
                                      "WFSerializationType": "WFContentPredicateTableTemplate"}}
    if input_ref is not None:
        params["WFContentItemInputParameter"] = var(input_ref)
    return action("filter.reminders", **params)


IN_JARVIS_LIST = {"Operator": 4, "Property": "List", "Removable": True,
                  "Values": {"Enumeration": {"Value": REMINDER_LIST, "WFSerializationType": "WFStringSubstitutableState"}}}
NOT_DONE = {"Operator": 4, "Property": "Is Completed", "Removable": True, "Values": {"Bool": False}}
MAIN_ONE = {"Operator": 4, "Property": "Is Flagged", "Removable": True, "Values": {"Bool": True}}


def remind_me(base):
    """Share a link (or just say "Hey Siri, Jarvis remind me"), say what it's for and pick the day.
    Makes one main reminder (flagged, with the link) in the Jarvis list of Apple's Reminders, with
    nudges tucked under it as subtasks: 2 days before and the day before at 9 AM, on the day at
    9 AM (the main one), 1 PM and 4 PM, then every day at midday for two weeks. Nudges whose time
    has already passed are skipped. A copy goes to Jarvis for the Reminders tab."""
    token = text_action("Bearer ")
    list_name = text_action(REMINDER_LIST)
    urls = action("detect.link", WFInput=var(SHORTCUT_INPUT))
    shared = text_action(out(urls, "URLs"), "\n", SHORTCUT_INPUT)
    found = action("text.match", WFMatchTextPattern=LINK_PATTERN, text=text(out(shared, "Text")))
    link = action("getitemfromlist", WFItemSpecifier="First Item", WFInput=var(out(found, "Matches")))
    what = action("ask", WFAskActionPrompt="What for?", WFInputType="Text")
    title = out(what, "Provided Input")
    day = action("ask", WFAskActionPrompt="Which day?", WFInputType="Date")
    D = out(day, "Provided Input")
    now = action("date", WFDateActionMode="Current Date")
    acts = [token, list_name, urls, shared, found, link, what, day, now]

    def new_reminder(title_parts, when, **extra):
        return action("addnewreminder", WFCalendarItemTitle=text(*title_parts),
                      WFCalendarDescriptor=var(out(list_name, "Text")),
                      WFAlertEnabled="Alert", WFAlertCustomTime=text(out(when, "Date")), **extra)

    # The main reminder: on the day at 9 AM, flagged, with the link when there is one.
    main_time = at_time(D, "09:00")
    acts.append(main_time)
    main_extra = dict(WFCalendarItemNotes=text(DONE_NOTE), WFFlag=True)
    with_link = new_reminder([title], main_time, WFURL=text(out(link, "Item from List")), **main_extra)
    no_link = new_reminder([title], main_time, **main_extra)
    pick, pick_end = if_block(100, out(link, "Item from List"), [with_link], [no_link])
    acts += pick
    parent = out(pick_end, "If Result")

    def nudge(label, day_ref, hhmm):
        when = at_time(day_ref, hhmm)
        gap = action("gettimebetweendates", WFInput=text(out(when, "Date")), WFTimeUntilFromDate=text(out(now, "Date")),
                     WFTimeUntilUnit="Minutes")
        child = new_reminder([label, title], when)
        tuck = action("setters.reminders", Mode="Set", WFContentItemPropertyName="Parent Reminder",
                      WFInput=var(out(child, "New Reminder")), WFReminderContentItemParentReminder=var(parent))
        group = uid()
        return [when, gap,
                action("conditional", GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=2, WFNumberValue=0,
                       WFInput={"Type": "Variable", "Variable": var(out(gap, "Time Between Dates"))}),
                child, tuck,
                action("conditional", GroupingIdentifier=group, WFControlFlowMode=2)]

    for n, label in ((-2, "In 2 days: "), (-1, "Tomorrow: ")):
        shifted = shift_days(D, n)
        acts += [shifted] + nudge(label, out(shifted, "Adjusted Date"), "09:00")
    acts += nudge("Today: ", D, "13:00") + nudge("Today: ", D, "16:00")
    for n in range(1, 15):
        shifted = shift_days(D, n)
        acts += [shifted] + nudge("Still to do: ", out(shifted, "Adjusted Date"), "12:00")

    post = post_dispatch(f"{base}/actions/workflows/reminders.yml/dispatches", token, [
        ("action", "add"), ("title", (title,)), ("date", (dated(D, "yyyy-MM-dd"),)),
        ("url", (out(link, "Item from List"),))])
    err = error_check(post)
    nice_day = dated(D, "EEEE d MMMM")
    report, _ = if_block(99, out(err, "Text"), [
        action("showresult", Text=text("Reminder set for ", nice_day, ". (It didn’t reach the Jarvis app. GitHub said: ",
                                       out(err, "Text"), ")")),
    ], contains="message", else_actions=[
        action("showresult", Text=text("Done! I’ll remind you on ", nice_day, ".")),
    ])
    acts += [post, err] + report
    return shortcut(acts, 0, ALL_INPUT_TYPES, ["ActionExtension"], 59667, 4282601983)


def jarvis_done(base):
    """Ticks off a Jarvis reminder and all its nudges. Run by Siri ("Jarvis done": pick from a list)
    or by the Done button in Jarvis, which passes the reminder's title as text."""
    token = text_action("Bearer ")
    given = text_action(SHORTCUT_INPUT)
    # The exact title (from the app's Done button). Run by Siri with no input, search for a title no
    # reminder has, rather than an empty one (which might be read as "any title").
    wanted, wanted_end = if_block(100, out(given, "Text"), [text_action(out(given, "Text"))],
                                  [text_action("(no title given to Jarvis done)")])
    by_title = reminder_filter([IN_JARVIS_LIST, NOT_DONE, MAIN_ONE,
                                {"Operator": 4, "Property": "Title", "Removable": True,
                                 "Values": {"String": text(out(wanted_end, "If Result"))}}])
    keep = action("getvariable", WFVariable=var(out(by_title, "Reminders")))
    everything = reminder_filter([IN_JARVIS_LIST, NOT_DONE, MAIN_ONE])
    none_left, _ = if_block(101, out(everything, "Reminders"), [
        action("showresult", Text=text("You’re all done. Nothing to tick off.")),
        action("exit"),
    ])
    not_found, _ = if_block(100, out(given, "Text"), [
        action("showresult", Text=text("I couldn’t find “", out(given, "Text"),
                                       "”. It may already be ticked off. Pick one, or tap Cancel.")),
    ])
    choose = action("choosefromlist", WFInput=var(out(everything, "Reminders")),
                    WFChooseFromListActionPrompt="Which one is done?")
    # No exact match (or no input): pick from the list instead.
    pick, pick_end = if_block(100, out(by_title, "Reminders"), [keep], [everything] + none_left + not_found + [choose])
    loop_group = uid()
    subtasks = reminder_filter([NOT_DONE], input_ref=prop(REPEAT_ITEM, "Subtasks"))
    loop = [
        action("repeat.each", GroupingIdentifier=loop_group, WFControlFlowMode=0, WFInput=var(out(pick_end, "If Result"))),
        subtasks,
        action("setters.reminders", Mode="Set", WFContentItemPropertyName="Is Completed",
               WFInput=var(out(subtasks, "Reminders")), WFReminderContentItemIsCompleted=1),
        action("setters.reminders", Mode="Set", WFContentItemPropertyName="Is Completed",
               WFInput=var(REPEAT_ITEM), WFReminderContentItemIsCompleted=1),
        post_dispatch(f"{base}/actions/workflows/reminders.yml/dispatches", token,
                      [("action", "done"), ("title", (prop(REPEAT_ITEM, "Title"),))]),
        action("showresult", Text=text("Ticked off: ", prop(REPEAT_ITEM, "Title"))),
        action("repeat.each", GroupingIdentifier=loop_group, WFControlFlowMode=2),
    ]
    return shortcut([token, given] + wanted + [by_title] + pick + loop, 0, ["WFStringContentItem"], [], 59690, 4251333119)


def get_me_jarvis(owner):
    """Siri can't open a home-screen web app, so "Hey Siri, get me Jarvis" opens it in Safari instead
    (connected once there with the same key; it shows the same lists)."""
    site = f"https://{owner.lower()}.github.io/Jarvis/"
    return shortcut([action("openurl", WFInput=text(site))], None, [], [], 59446, 4282601983)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    owner = sys.argv[1]
    repo = sys.argv[2] if len(sys.argv) > 2 else "jarvis-data"
    base = f"https://api.github.com/repos/{owner}/{repo}"
    here = os.path.dirname(os.path.abspath(__file__))
    for name, build in (("Save to Jarvis", save_to_jarvis), ("Add to Jarvis", add_to_jarvis),
                        ("Jarvis remind me", remind_me), ("Jarvis done", jarvis_done),
                        ("Get me Jarvis", lambda _: get_me_jarvis(owner))):
        with open(os.path.join(here, name + ".plist"), "wb") as f:
            plistlib.dump(build(base), f, fmt=plistlib.FMT_XML)
        print("wrote", name + ".plist")


if __name__ == "__main__":
    main()
