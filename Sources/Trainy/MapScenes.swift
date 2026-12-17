import MapKit
import SwiftUI
import TrainyCore

/// What the one shared map shows. Every tab describes its own scene; the map
/// stays on screen when the tab changes and glides from one scene to the next.
struct MapScene {
    var routes: [RouteLine]
    var pins: [MapPin]
    var region: MKCoordinateRegion
    /// When this changes the camera glides to `region`.
    var focusID: String
    var followOnOpen = false
    var showsControls = true
    var directory: [RailStation] = []
}

enum MapScenes {
    // MARK: My Trains

    /// Every route stays on the map with the same identity, so picking a train
    /// only restyles the lines and moves the camera. The picked route is
    /// bright, the others fade back.
    static func trains(_ trips: [Trip], selected: Trip?) -> MapScene {
        var routes = trips.reversed().map { trip in
            RouteLine(
                id: trip.id,
                points: trip.route,
                highlighted: selected == nil ? trip.isLive : trip.liveIndex == nil,
                dimmed: selected != nil && selected?.id != trip.id
            )
        }
        // For a running train, the part already covered is drawn bright on top.
        if let trip = selected, !trip.coveredRoute.isEmpty {
            routes.append(RouteLine(id: "covered-\(trip.id)", points: trip.coveredRoute))
        }

        var pins: [MapPin] = []
        if let trip = selected {
            pins = trip.stopPins
        } else {
            // One named dot per city where a trip starts or ends: the
            // traveller's own stops, which can be mid-way along the train's line.
            var seen = Set<String>()
            for trip in trips {
                for (code, city, point) in [(trip.fromCode, trip.fromCity, trip.fromCoordinate), (trip.toCode, trip.toCity, trip.toCoordinate)] {
                    if let point, seen.insert(code).inserted {
                        pins.append(MapPin(id: "city-\(code)", title: city, coordinate: point, kind: .stop))
                    }
                }
            }
        }
        for trip in trips where selected == nil || selected?.id == trip.id {
            if let position = trip.position {
                pins.append(MapPin(id: "train-\(trip.id)", title: trip.number, coordinate: position, kind: .train,
                                   heading: trip.routeHeading))
            }
        }

        // The sample set spans the country; real trips are framed by their own routes.
        let overview = trips.isEmpty ? MapRegions.india : MapRegions.fitting(trips.flatMap(\.route), scale: 1.35)
        return MapScene(
            routes: routes,
            pins: pins,
            region: selected.map { MapRegions.fitting($0.route) } ?? overview,
            focusID: "trains:" + (selected?.id ?? "all:" + signature(trips.map(\.id)))
        )
    }

    // MARK: Friends

    static func friends(_ friends: [FriendTrip], focused: FriendTrip?) -> MapScene {
        let routes = friends.map {
            RouteLine(id: "friend-\($0.id)", points: $0.route, highlighted: $0.travelling, dashed: !$0.travelling, dimmed: focused != nil && focused?.id != $0.id)
        }
        var pins: [MapPin] = []
        for friend in friends where focused == nil || focused?.id == friend.id {
            // The friend's own stops; the ends of the line only when the server has no coordinates for them.
            if let first = friend.fromCoordinate ?? friend.route.first {
                pins.append(MapPin(id: "\(friend.id)-from", title: focused == nil ? "" : friend.fromCode, coordinate: first, kind: .stop))
            }
            if let last = friend.toCoordinate ?? friend.route.last {
                pins.append(MapPin(id: "\(friend.id)-to", title: focused == nil ? "" : friend.toCode, coordinate: last, kind: .stop))
            }
            if let position = friend.position {
                pins.append(MapPin(id: "friend-pin-\(friend.id)", title: "", coordinate: position, kind: .friend(friend.initials, Color(hex: friend.colorHex))))
            }
        }
        let overview = friends.isEmpty ? MapRegions.india : MapRegions.fitting(friends.flatMap(\.route), scale: 1.35)
        return MapScene(
            routes: routes,
            pins: pins,
            region: focused.map { MapRegions.fitting($0.route) } ?? overview,
            focusID: "friends:" + (focused?.id ?? "all:" + signature(friends.map(\.id)))
        )
    }

    // MARK: Passport

    /// The routes travelled, as quiet lines over the whole country.
    static func passport(pastTrips: [PastTrip]) -> MapScene {
        let routes: [RouteLine] = pastTrips.compactMap { trip in
            trip.route.map { RouteLine(id: "passport-\(trip.id)", points: $0) }
        }
        return MapScene(routes: routes, pins: [], region: MapRegions.india, focusID: "passport", showsControls: false)
    }

    /// Changes only when an item is added or removed, not when the list is re-sorted.
    private static func signature(_ ids: [String]) -> String {
        ids.sorted().joined(separator: ",")
    }
}
