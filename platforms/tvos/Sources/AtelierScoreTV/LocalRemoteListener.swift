import Foundation
import Network

/// Lightweight local Wi-Fi listener stub built on Apple's Network framework.
/// Serves `/remote` pairing hints for phones on the same LAN.
final class LocalRemoteListener: ObservableObject {
    @Published private(set) var isRunning: Bool = false
    @Published private(set) var endpointDescription: String = "Starting…"

    private let port: NWEndpoint.Port
    private var listener: NWListener?

    init(port: UInt16 = 8787) {
        self.port = NWEndpoint.Port(rawValue: port) ?? 8787
        self.endpointDescription = "http://<apple-tv-ip>:\(port)/remote"
    }

    func start() {
        guard listener == nil else { return }
        do {
            let params = NWParameters.tcp
            let newListener = try NWListener(using: params, on: port)
            newListener.stateUpdateHandler = { [weak self] state in
                DispatchQueue.main.async {
                    guard let self else { return }
                    switch state {
                    case .ready:
                        self.isRunning = true
                        self.endpointDescription = "http://<apple-tv-ip>:\(self.port)/remote"
                    case .failed, .cancelled:
                        self.isRunning = false
                        self.endpointDescription = "Offline"
                    default:
                        break
                    }
                }
            }
            newListener.newConnectionHandler = { connection in
                self.handleConnection(connection)
            }
            newListener.start(queue: .global(qos: .utility))
            listener = newListener
        } catch {
            endpointDescription = "Unavailable"
        }
    }

    func stop() {
        listener?.cancel()
        listener = nil
        isRunning = false
    }

    private func handleConnection(_ connection: NWConnection) {
        connection.start(queue: .global(qos: .utility))
        connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { _, _, _, _ in
            let body = """
            {"app":"Atelier Score","platform":"tvos","remote":"/remote","status":"ready"}
            """
            let response = (
                "HTTP/1.1 200 OK\r\n" +
                    "Content-Type: application/json; charset=utf-8\r\n" +
                    "Content-Length: \(body.utf8.count)\r\n" +
                    "Connection: close\r\n\r\n" +
                    body
            )
            connection.send(content: response.data(using: .utf8), completion: .contentProcessed { _ in
                connection.cancel()
            })
        }
    }
}
