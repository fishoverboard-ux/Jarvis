import SwiftUI

struct SettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var key = APIKeyStore.key ?? ""
    @State private var saved = APIKeyStore.hasKey

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    SecureField("sk-ant-…", text: $key)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button(saved ? "Update key" : "Save key") {
                        APIKeyStore.key = key
                        saved = APIKeyStore.hasKey
                        dismiss()
                    }
                    .disabled(key.trimmingCharacters(in: .whitespaces).isEmpty)
                    if saved {
                        Button("Remove key", role: .destructive) {
                            APIKeyStore.key = nil
                            key = ""
                            saved = false
                        }
                    }
                } header: {
                    Text("Claude key")
                } footer: {
                    Text("Jarvis uses Claude to watch recipe videos and write them up. The key is stored only in this iPhone's Keychain.")
                }

                Section("How to get a key") {
                    Text("1. Go to console.anthropic.com on your Mac and sign in (it's separate from your Claude chat account).")
                    Text("2. Under Billing, add a few pounds of credit.")
                    Text("3. Under API Keys, create a key called Jarvis and copy it.")
                    Text("4. Paste it here. Your Mac and iPhone share a clipboard.")
                    Link("Open console.anthropic.com", destination: URL(string: "https://console.anthropic.com/settings/keys")!)
                }

                Section("Cost") {
                    Text("Each recipe from a video costs roughly 5 to 15p. Recipe websites with a recipe card are read for free, without Claude.")
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
            }
        }
    }
}
