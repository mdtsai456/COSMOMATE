"""The endpoints. Importing this package registers all of them in `routes`."""

from app.web import Routes

routes = Routes()

from app.routers import (  # noqa: E402, F401  They add themselves to `routes` as they are imported.
    admin,
    assignments,
    auth,
    cases,
    moods,
    notifications,
    push,
    tasks,
    watch,
)
