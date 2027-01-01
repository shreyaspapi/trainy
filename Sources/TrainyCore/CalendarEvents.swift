import Foundation

/// One calendar event for a followed train, ready for EventKit.
public struct CalendarEventDraft: Hashable, Sendable {
    /// The saved trip's id (`12951-2026-12-09`), remembered once the event is added.
    public let tripID: String
    public let title: String
    public let start: Date
    public let end: Date
    /// The boarding station's name.
    public let location: String
    public let notes: String
    /// `trainy://train/12951/2026-12-09`, which opens the train in Trainy.
    public let url: URL
}

/// What Calendar Sync adds: one event per upcoming saved train, at the
/// timetable times known when it is added, and never the same train twice.
public enum CalendarPlan {
    /// `12951 Mumbai Rajdhani · MMCT to NDLS`
    public static func title(number: String, name: String, fromCode: String, toCode: String) -> String {
        tr("%@ %@ · %@ to %@", number, name, fromCode, toCode)
    }

    /// The event's notes: the stations, the booking when there is one, and a
    /// line saying the times are the timetable's.
    public static func notes(fromStation: String, toStation: String, pnr: String, coach: String?, berth: Int?, berthType: String?) -> String {
        var lines = [tr("%@ to %@", fromStation, toStation)]
        if !pnr.isEmpty { lines.append(tr("PNR %@", pnr)) }
        if let coach, !coach.isEmpty {
            var seat = berth.map { tr("Coach %@, Berth %lld", coach, $0) } ?? tr("Coach %@", coach)
            if let berthType, !berthType.isEmpty { seat += " (\(berthType))" }
            lines.append(seat)
        }
        lines.append(tr("Timetable times when this was added. Open Trainy for live running."))
        return lines.joined(separator: "\n")
    }

    /// The event for a saved train, from the traveller's boarding station to
    /// their stop, at the timetable times. Nil when the timetable doesn't say
    /// both times.
    public static func draft(trip: Trip, train: TrainDTO) -> CalendarEventDraft? {
        let from = train.stops.first { $0.code.uppercased() == trip.fromCode.uppercased() }
        let to = train.stops.last { $0.code.uppercased() == trip.toCode.uppercased() }
        guard let start = from?.scheduledDeparture ?? from?.scheduledArrival,
              let end = to?.scheduledArrival ?? to?.scheduledDeparture,
              end > start else { return nil }
        return CalendarEventDraft(
            tripID: trip.id,
            title: title(number: trip.number, name: trip.name, fromCode: trip.fromCode, toCode: trip.toCode),
            start: start,
            end: end,
            location: trip.fromStation,
            notes: notes(
                fromStation: trip.fromStation, toStation: trip.toStation, pnr: trip.pnr,
                coach: trip.seat?.coach, berth: trip.seat?.berth, berthType: trip.seat?.berthType
            ),
            url: PushTripRef(trainNumber: train.number, date: train.date).url
        )
    }

    /// The drafts still to add: trains that haven't left yet and weren't added before.
    public static func pending(_ drafts: [CalendarEventDraft], added: Set<String>, now: Date) -> [CalendarEventDraft] {
        var seen = added
        return drafts.filter { $0.start > now && seen.insert($0.tripID).inserted }
    }

    /// Forgets trips whose journey started more than `days` ago, so the list
    /// of added trips doesn't grow for ever. Ids end in the `yyyy-MM-dd` date.
    public static func prune(_ added: Set<String>, today: String, days: Int = 60) -> Set<String> {
        guard let todayDate = IST.date(isoDay: today) else { return added }
        let cutoff = todayDate.addingTimeInterval(-Double(days) * 86_400)
        return added.filter { id in
            guard id.count > 10, let date = IST.date(isoDay: String(id.suffix(10))) else { return true }
            return date >= cutoff
        }
    }
}
