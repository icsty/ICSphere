export default function AdminDashboard() {
  return (
    <>
      <header className="page-heading">
        <p className="section-kicker">Administration</p>
        <h1>Admin dashboard</h1>
        <p>
          Manage student registrations and keep the department
          informed through academic announcements.
        </p>
      </header>

      <section className="quick-links admin-quick-links">
        <h2>Administration</h2>

        <a href="/admin/registrations">
          <strong>Registration review</strong>
          <span>
            Review student applications and manage registration decisions.
          </span>
        </a>

        <a href="/admin/announcements">
          <strong>Manage announcements</strong>
          <span>
            Create, edit, publish, and manage academic announcements.
          </span>
        </a>
      </section>
    </>
  )
}
