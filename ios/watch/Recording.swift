// The watch's one screen: the workout that's being recorded, with how long it
// has gone on, the heart rate and the calories, and the button that ends it.
import SwiftUI

struct Recording: View {
    @ObservedObject var recorder: Recorder
    /// What the app is for, where no workout is being recorded.
    let hint: String

    var body: some View {
        switch recorder.state {
        case .idle:
            idle(hint)
        case .recording(let since):
            VStack(alignment: .leading, spacing: 4) {
                Text(since, style: .timer)
                    .font(.system(.title, design: .rounded).monospacedDigit())
                    .foregroundStyle(.yellow)
                measure(recorder.heartRate, "BPM", .red)
                measure(recorder.energy, "KCAL", .green)
                Spacer(minLength: 0)
                Button("End", role: .destructive) { recorder.end(save: true) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .saving:
            ProgressView("Saving")
        case .saved:
            idle("Saved to Health.")
        case .failed(let reason):
            idle(reason)
        }
    }

    private func idle(_ text: String) -> some View {
        VStack(spacing: 8) {
            Text(text)
                .font(.footnote)
                .multilineTextAlignment(.center)
            Button("Start") { Task { await recorder.start() } }
        }
    }

    private func measure(_ value: Double?, _ unit: String, _ color: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(value.map { String(Int($0.rounded())) } ?? "--")
                .font(.system(.title2, design: .rounded).monospacedDigit())
            Text(unit)
                .font(.footnote)
                .foregroundStyle(color)
        }
    }
}
