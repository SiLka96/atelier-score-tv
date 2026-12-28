sub init()
    m.top.setFocus(true)

    m.modes = ["PADEL", "TEAM", "HIIT", "POKER"]
    m.modeIndex = 0
    m.activeSide = 0 ' 0 = Left / North, 1 = Right / South

    m.leftVal = 0
    m.rightVal = 0
    m.padelPoints = ["0", "15", "30", "40", "AD"]

    m.leftTitle = m.top.findNode("leftTitle")
    m.rightTitle = m.top.findNode("rightTitle")
    m.leftScore = m.top.findNode("leftScore")
    m.rightScore = m.top.findNode("rightScore")
    m.statusLabel = m.top.findNode("statusLabel")

    m.cards = []
    m.cardBorders = []
    m.cardTexts = []
    for i = 0 to 3
        m.cards.push(m.top.findNode("card" + i.toStr()))
        m.cardBorders.push(m.top.findNode("cardBorder" + i.toStr()))
        m.cardTexts.push(m.top.findNode("cardText" + i.toStr()))
    end for

    renderUI()
end sub

sub renderUI()
    for i = 0 to 3
        if i = m.modeIndex
            m.cards[i].color = "0x2E2C28FF"
            m.cardBorders[i].color = "0xD4B483FF"
            m.cardTexts[i].color = "0xFAF8F5FF"
        else
            m.cards[i].color = "0x242320FF"
            m.cardBorders[i].color = "0x3A3732FF"
            m.cardTexts[i].color = "0xEAE7E1B0"
        end if
    end for

    mode = m.modes[m.modeIndex]
    if mode = "PADEL"
        m.leftTitle.text = "NORTH"
        m.rightTitle.text = "SOUTH"
        li = m.leftVal mod 5
        ri = m.rightVal mod 5
        m.leftScore.text = m.padelPoints[li]
        m.rightScore.text = m.padelPoints[ri]
    else if mode = "TEAM"
        m.leftTitle.text = "HOME"
        m.rightTitle.text = "AWAY"
        m.leftScore.text = m.leftVal.toStr()
        m.rightScore.text = m.rightVal.toStr()
    else if mode = "HIIT"
        m.leftTitle.text = "ROUND"
        m.rightTitle.text = "INTERVAL (S)"
        m.leftScore.text = (m.leftVal + 1).toStr()
        m.rightScore.text = (20 + (m.rightVal * 10)).toStr()
    else
        m.leftTitle.text = "SMALL BLIND"
        m.rightTitle.text = "BIG BLIND"
        sb = 25 * (m.leftVal + 1)
        m.leftScore.text = sb.toStr()
        m.rightScore.text = (sb * 2).toStr()
    end if

    sideName = "LEFT"
    if m.activeSide = 1 then sideName = "RIGHT"
    m.statusLabel.text = mode + "  ·  Active Column: " + sideName + "  ·  OK: Switch Column  ·  Replay: Reset"
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false

    if key = "left"
        m.modeIndex = (m.modeIndex + 3) mod 4
        m.leftVal = 0
        m.rightVal = 0
        renderUI()
        return true
    else if key = "right"
        m.modeIndex = (m.modeIndex + 1) mod 4
        m.leftVal = 0
        m.rightVal = 0
        renderUI()
        return true
    else if key = "up"
        if m.activeSide = 0
            m.leftVal = m.leftVal + 1
        else
            m.rightVal = m.rightVal + 1
        end if
        renderUI()
        return true
    else if key = "down"
        if m.activeSide = 0 and m.leftVal > 0
            m.leftVal = m.leftVal - 1
        else if m.activeSide = 1 and m.rightVal > 0
            m.rightVal = m.rightVal - 1
        end if
        renderUI()
        return true
    else if key = "OK"
        m.activeSide = 1 - m.activeSide
        renderUI()
        return true
    else if key = "replay" or key = "play"
        m.leftVal = 0
        m.rightVal = 0
        renderUI()
        return true
    end if

    return false
end function
