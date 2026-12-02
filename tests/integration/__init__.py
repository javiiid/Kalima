"""Cross-section integration tests.

Each module here drives the real ``app.web.Handler`` (and, where the route
delegates to it, the real service/DB layer) over a loopback socket, so a
regression in the wiring between HTTP, storage and the domain services is
caught even when the individual units still pass.
"""
