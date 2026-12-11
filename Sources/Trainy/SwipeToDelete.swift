import SwiftUI

/// Swipe a row left to delete it, for rows that are not in a `List`.
/// A short swipe leaves a trash button showing; a long one deletes at once.
/// Tapping the row while it is open closes it.
struct SwipeToDelete: ViewModifier {
    let label: String
    let onDelete: () -> Void

    @State private var offset: CGFloat = 0
    @State private var isOpen = false
    /// Set once a drag is known to be sideways, so scrolling is left alone.
    @State private var tracking = false

    private let buttonWidth: CGFloat = 84
    private let deleteDistance: CGFloat = 200

    func body(content: Content) -> some View {
        content
            .overlay {
                if isOpen {
                    Color.clear
                        .contentShape(Rectangle())
                        .onTapGesture { settle(open: false) }
                }
            }
            .offset(x: offset)
            .background(alignment: .trailing) {
                if offset < 0 {
                    // An inset, rounded red button with the word, as in the design.
                    Button(role: .destructive) { delete() } label: {
                        Text("Remove")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color.white)
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .background(Color.red, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                            .padding(.vertical, 8)
                            .padding(.leading, 8)
                            .frame(width: max(buttonWidth, -offset))
                    }
                    .buttonStyle(.plain)
                    .accessibilityHidden(true)
                }
            }
            .clipped()
            .simultaneousGesture(
                DragGesture(minimumDistance: 16)
                    .onChanged { value in
                        if !tracking {
                            guard abs(value.translation.width) > abs(value.translation.height) * 1.5 else { return }
                            tracking = true
                        }
                        let start: CGFloat = isOpen ? -buttonWidth : 0
                        offset = min(0, start + value.translation.width)
                    }
                    .onEnded { value in
                        guard tracking else { return }
                        tracking = false
                        let start: CGFloat = isOpen ? -buttonWidth : 0
                        let end = start + value.predictedEndTranslation.width
                        if end < -deleteDistance {
                            delete()
                        } else {
                            settle(open: end < -buttonWidth / 2)
                        }
                    }
            )
            .accessibilityAction(named: Text(label)) { onDelete() }
    }

    private func settle(open: Bool) {
        withAnimation(.snappy(duration: 0.3)) {
            isOpen = open
            offset = open ? -buttonWidth : 0
        }
    }

    private func delete() {
        withAnimation(.snappy(duration: 0.25)) { offset = -1000 }
        isOpen = false
        onDelete()
    }
}

extension View {
    func swipeToDelete(label: String, onDelete: @escaping () -> Void) -> some View {
        modifier(SwipeToDelete(label: label, onDelete: onDelete))
    }
}
