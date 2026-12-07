import SwiftUI
import SwiftData

struct MealPlanView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \MealPlanEntry.day) private var entries: [MealPlanEntry]
    @State private var weekStart = JarvisCalendar.weekStart(for: Date())
    @State private var addingDay: PlanDay?
    @State private var ingredientBatch: IngredientBatch?

    private let calendar = JarvisCalendar.calendar

    private var days: [Date] { JarvisCalendar.days(inWeekStarting: weekStart) }

    private var weekEntries: [MealPlanEntry] {
        guard let end = calendar.date(byAdding: .day, value: 7, to: weekStart) else { return [] }
        return entries.filter { $0.day >= weekStart && $0.day < end }
    }

    var body: some View {
        NavigationStack {
            List {
                ForEach(days, id: \.self) { day in
                    Section {
                        ForEach(meals(on: day)) { entry in
                            MealRow(entry: entry)
                        }
                        .onDelete { offsets in
                            let doomed = offsets.map { meals(on: day)[$0] }
                            doomed.forEach { context.delete($0) }
                        }
                        Button {
                            addingDay = PlanDay(date: day)
                        } label: {
                            Label("Add meal", systemImage: "plus")
                                .font(.subheadline)
                        }
                    } header: {
                        HStack {
                            Text(day.formatted(.dateTime.weekday(.wide).day().month(.abbreviated)))
                            if calendar.isDateInToday(day) {
                                Text("Today")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.teal, in: Capsule())
                                    .foregroundStyle(.white)
                            }
                        }
                    }
                }
            }
            .navigationTitle(weekTitle)
            .navigationDestination(for: Recipe.self) { recipe in
                RecipeDetailView(recipe: recipe)
            }
            .toolbar {
                ToolbarItemGroup(placement: .topBarLeading) {
                    Button {
                        moveWeek(by: -1)
                    } label: {
                        Image(systemName: "chevron.left")
                    }
                    Button {
                        moveWeek(by: 1)
                    } label: {
                        Image(systemName: "chevron.right")
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    if !calendar.isDate(weekStart, equalTo: Date(), toGranularity: .weekOfYear) {
                        Button("This week") {
                            weekStart = JarvisCalendar.weekStart(for: Date())
                        }
                    }
                }
            }
            .safeAreaInset(edge: .bottom) {
                let recipes = uniqueRecipes(in: weekEntries)
                if !recipes.isEmpty {
                    Button {
                        ingredientBatch = IngredientBatch(recipes: recipes, title: "This week's shop")
                    } label: {
                        Label("Shop for this week's meals", systemImage: "cart.badge.plus")
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                    }
                    .buttonStyle(.borderedProminent)
                    .padding()
                    .background(.bar)
                }
            }
            .sheet(item: $addingDay) { planDay in
                AddMealSheet(day: planDay.date)
            }
            .sheet(item: $ingredientBatch) { batch in
                IngredientPickerView(batch: batch)
            }
        }
    }

    private var weekTitle: String {
        if calendar.isDate(weekStart, equalTo: Date(), toGranularity: .weekOfYear) { return "This week" }
        return "w/c " + weekStart.formatted(.dateTime.day().month(.abbreviated))
    }

    private func meals(on day: Date) -> [MealPlanEntry] {
        let order = MealPlanEntry.mealTypes
        return entries
            .filter { calendar.isDate($0.day, inSameDayAs: day) }
            .sorted { (order.firstIndex(of: $0.meal) ?? 9) < (order.firstIndex(of: $1.meal) ?? 9) }
    }

    private func uniqueRecipes(in entries: [MealPlanEntry]) -> [Recipe] {
        var seen = Set<PersistentIdentifier>()
        return entries.compactMap { $0.recipe }.filter { seen.insert($0.persistentModelID).inserted }
    }

    private func moveWeek(by weeks: Int) {
        if let next = calendar.date(byAdding: .weekOfYear, value: weeks, to: weekStart) {
            weekStart = next
        }
    }
}

struct PlanDay: Identifiable {
    let id = UUID()
    let date: Date
}

struct MealRow: View {
    let entry: MealPlanEntry

    var body: some View {
        if let recipe = entry.recipe {
            NavigationLink(value: recipe) {
                content
            }
        } else {
            content
        }
    }

    private var content: some View {
        HStack(spacing: 12) {
            Text(entry.meal)
                .font(.caption.bold())
                .foregroundStyle(.secondary)
                .frame(width: 70, alignment: .leading)
            Text(entry.displayTitle)
        }
    }
}

/// Pick a recipe (or type something like "Takeaway") for a day.
struct AddMealSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context
    @Query(sort: \Recipe.title) private var recipes: [Recipe]
    let day: Date
    @State private var meal = "Dinner"
    @State private var customTitle = ""
    @State private var search = ""

    private var filtered: [Recipe] {
        let q = search.trimmingCharacters(in: .whitespaces)
        return q.isEmpty ? recipes : recipes.filter { $0.title.localizedCaseInsensitiveContains(q) }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Picker("Meal", selection: $meal) {
                        ForEach(MealPlanEntry.mealTypes, id: \.self) { Text($0) }
                    }
                    .pickerStyle(.segmented)
                }
                Section("Something else") {
                    HStack {
                        TextField("e.g. Takeaway, leftovers", text: $customTitle)
                            .onSubmit(addCustom)
                        Button("Add", action: addCustom)
                            .disabled(customTitle.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
                Section("From your recipes") {
                    if recipes.isEmpty {
                        Text("Save some recipes first and they'll show up here.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(filtered) { recipe in
                        Button {
                            add(recipe: recipe)
                        } label: {
                            RecipeRow(recipe: recipe)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .searchable(text: $search, prompt: "Search recipes")
            .navigationTitle(day.formatted(.dateTime.weekday(.wide).day().month(.wide)))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }

    private func add(recipe: Recipe) {
        context.insert(MealPlanEntry(day: day, meal: meal, recipe: recipe))
        try? context.save()
        dismiss()
    }

    private func addCustom() {
        let title = customTitle.trimmingCharacters(in: .whitespaces)
        guard !title.isEmpty else { return }
        context.insert(MealPlanEntry(day: day, meal: meal, customTitle: title))
        try? context.save()
        dismiss()
    }
}

/// From a recipe page: "Add to meal plan".
struct PlanRecipeSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context
    let recipe: Recipe
    @State private var day = Date()
    @State private var meal = "Dinner"

    var body: some View {
        NavigationStack {
            Form {
                DatePicker("Day", selection: $day, displayedComponents: .date)
                    .datePickerStyle(.graphical)
                Picker("Meal", selection: $meal) {
                    ForEach(MealPlanEntry.mealTypes, id: \.self) { Text($0) }
                }
                .pickerStyle(.segmented)
            }
            .navigationTitle("Plan \(recipe.title)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        context.insert(MealPlanEntry(day: day, meal: meal, recipe: recipe))
                        try? context.save()
                        dismiss()
                    }
                }
            }
        }
    }
}
