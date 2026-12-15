using API.Services.Invoices;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace API.Controllers;

/// <summary>
/// The settings-based rules the client applies while the user types, read-only, so the client never holds its own
/// copy of a rule the server checks.
/// </summary>
[Authorize]
[ApiController]
[Route("api/rules")]
public class RulesController(IOptions<AllocationNumberOptions> allocation) : ControllerBase
{
    /// <summary>
    /// The allocation-number schedule (spec §5.2a), earliest first: from each <c>from</c> date, an invoice whose
    /// pre-VAT amount is above <c>preVatAbove</c> needs an allocation number. Before the first row there is no check.
    /// </summary>
    [HttpGet("allocation-thresholds")]
    [ProducesResponseType<IReadOnlyList<AllocationThreshold>>(StatusCodes.Status200OK)]
    public ActionResult<IReadOnlyList<AllocationThreshold>> GetAllocationThresholds() =>
        Ok(allocation.Value.Schedule());
}
